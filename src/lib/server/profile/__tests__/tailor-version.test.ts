import { describe, expect, it, vi } from 'vitest';
import {
	applyModelOpinions,
	applyVerdictReasons,
	mustLimitFor,
	refFor,
	reviewedSelection,
	selectionPromptVariables,
	shortlistFor,
	type PreparedSelection
} from '../tailor-version';
import { promptTemplates } from '#lib/server/ai-chat/prompt-templates.ts';
import { renderPrompt } from '#lib/server/ai-chat/render-prompt.ts';
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import { selectForJob, type Candidate, type Decision } from '#lib/tailoring.ts';

// The module reaches for the database, the model and the embedding provider at
// import time; none of that is what these tests are about.
vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: { query: {} } }));
vi.mock('#lib/server/ai-chat/utils.ts', () => ({ createAndGenerateAiChat: vi.fn() }));
vi.mock('#lib/server/documents/content-embeddings.ts', () => ({
	semanticScoreUnits: vi.fn(),
	poolKey: (t: string, id: number) => `${t}:${id}`
}));
vi.mock('#lib/server/documents/content-retrieval.ts', () => ({
	scoreUnitAgainstQuery: vi.fn(() => 0)
}));
vi.mock('#lib/server/job/skill-ontology.ts', () => ({
	assumedLevels: vi.fn(async () => new Map()),
	expandUpwardBySeed: vi.fn(async () => new Map()),
	resolveConcepts: vi.fn(async () => new Map())
}));

function bullet(id: number, score: number, over: Partial<Candidate> = {}): Candidate {
	return {
		entityType: OVERRIDE_ENTITIES.achievement,
		entityId: id,
		parentId: 1,
		label: `bullet ${id}`,
		chars: 100,
		visible: true,
		pinned: false,
		score,
		...over
	};
}

const FLOOR = 0.5;

describe('refFor', () => {
	it('names each entity in terms the model can copy back', () => {
		expect(refFor({ entityType: OVERRIDE_ENTITIES.achievement, entityId: 7 })).toBe('bullet:7');
		expect(refFor({ entityType: OVERRIDE_ENTITIES.sideProject, entityId: 7 })).toBe('project:7');
		expect(refFor({ entityType: OVERRIDE_ENTITIES.skill, entityId: 7 })).toBe('skill:7');
	});

	it('gives a role’s technology its own name, not the skills block’s', () => {
		// They are different tables. One application's review was shown 28 of them
		// as `skill:`, which also claimed a skills-block row that did not exist.
		expect(refFor({ entityType: OVERRIDE_ENTITIES.technology, entityId: 7 })).toBe('tech:7');
	});
});

describe('applyModelOpinions', () => {
	it('sinks a dropped candidate below any floor', () => {
		const candidates = [bullet(1, 0.9)];
		const { candidates: adjusted } = applyModelOpinions(
			candidates,
			[{ ref: 'bullet:1', action: 'drop', reason: 'Not relevant here.' }],
			FLOOR
		);
		expect(adjusted[0].score).toBeLessThan(FLOOR);
	});

	it('lifts a kept candidate to the floor without inventing relevance', () => {
		const candidates = [bullet(1, 0.1)];
		const { candidates: adjusted } = applyModelOpinions(
			candidates,
			[{ ref: 'bullet:1', action: 'keep', reason: 'The only Kubernetes evidence.' }],
			FLOOR
		);
		expect(adjusted[0].score).toBe(FLOOR);
	});

	it('carries the reason through, so the applicant reads the model, not the ranker', () => {
		const { verdicts } = applyModelOpinions(
			[bullet(1, 0.9)],
			[{ ref: 'bullet:1', action: 'drop', reason: 'Frontend work, not data engineering.' }],
			FLOOR
		);
		// The action rides along with the reason: a sentence written to defend an
		// item must not end up next to an exclusion that overruled it.
		expect(verdicts.get('bullet:1')).toEqual({
			action: 'drop',
			reason: 'Frontend work, not data engineering.'
		});
	});

	it('ignores refs that are not on the shortlist', () => {
		// An invented ref must not become a decision about something else.
		const candidates = [bullet(1, 0.9)];
		const { candidates: adjusted, verdicts } = applyModelOpinions(
			candidates,
			[{ ref: 'bullet:999', action: 'drop', reason: 'Made up.' }],
			FLOOR
		);
		expect(adjusted[0].score).toBe(0.9);
		expect(verdicts.size).toBe(0);
	});

	it('refuses to act on a pinned candidate', () => {
		// A skill the job requires is not the model's to remove — that rule is
		// enforced before the model is asked, and again on the way back.
		const skill = bullet(5, 1, { entityType: OVERRIDE_ENTITIES.skill, pinned: true });
		const { candidates: adjusted } = applyModelOpinions(
			[skill],
			[{ ref: 'skill:5', action: 'drop', reason: 'Trying it on.' }],
			FLOOR
		);
		expect(adjusted[0].score).toBe(1);
	});

	it('ignores a verdict that is neither must, keep nor drop', () => {
		const { candidates: adjusted } = applyModelOpinions(
			[bullet(1, 0.9)],
			[{ ref: 'bullet:1', action: 'maybe', reason: 'Unsure.' }],
			FLOOR
		);
		expect(adjusted[0]).toEqual(bullet(1, 0.9));
	});

	it('flags a dropped candidate, so no reason quotes its sunk score', () => {
		const { candidates: adjusted } = applyModelOpinions(
			[bullet(1, 0.9)],
			[{ ref: 'bullet:1', action: 'drop', reason: 'Not relevant here.' }],
			FLOOR
		);
		expect(adjusted[0].vetoed).toBe(true);
	});

	it('changes nothing with a keep on a line above the floor', () => {
		// Which is why must exists: the trim ranks everything above the floor by
		// score, so this verdict cannot keep a line the page would cut.
		const { candidates: adjusted } = applyModelOpinions(
			[bullet(1, 0.56)],
			[{ ref: 'bullet:1', action: 'keep', reason: 'Shows team leadership.' }],
			FLOOR
		);
		expect(adjusted[0]).toEqual(bullet(1, 0.56));
	});

	it('marks a must as vouched, which the trim does hear', () => {
		const { candidates: adjusted, verdicts } = applyModelOpinions(
			[bullet(1, 0.56), bullet(2, 0.3)],
			[
				{ ref: 'bullet:1', action: 'MUST', reason: 'The posting asks for coaching.' },
				{ ref: 'bullet:2', action: 'must', reason: 'The only database line.' }
			],
			FLOOR,
			undefined,
			2
		);
		expect(adjusted[0]).toMatchObject({ vouched: true, score: 0.56 });
		// A must is a keep as well, so a line under the floor is lifted to it.
		expect(adjusted[1]).toMatchObject({ vouched: true, score: FLOOR });
		expect(verdicts.get('bullet:1')?.action).toBe('must');
	});

	it('sheds the musts on the best-scored lines when there are a few more than the limit', () => {
		// A high score prints anyway, so a must there protects nothing: the slip
		// costs that one, not the eight that are a real choice.
		const { candidates: adjusted, mustsIgnored } = applyModelOpinions(
			[bullet(1, 0.56), bullet(2, 0.7), bullet(3, 0.3)],
			[
				{ ref: 'bullet:1', action: 'must', reason: 'a' },
				{ ref: 'bullet:2', action: 'must', reason: 'b' },
				{ ref: 'bullet:3', action: 'must', reason: 'c' }
			],
			FLOOR,
			undefined,
			2
		);
		expect(adjusted.map((c) => !!c.vouched)).toEqual([true, false, true]);
		// Shed to a keep, which lifts nothing that is above the floor already.
		expect(adjusted[1]).toMatchObject({ score: 0.7 });
		expect(mustsIgnored).toBe(1);
	});

	it('reads every must as a keep past twice the limit', () => {
		// Marking most of the page essential is not a choice between lines.
		const { candidates: adjusted, mustsIgnored } = applyModelOpinions(
			[bullet(1, 0.56), bullet(2, 0.7), bullet(3, 0.3)],
			[
				{ ref: 'bullet:1', action: 'must', reason: 'a' },
				{ ref: 'bullet:2', action: 'must', reason: 'b' },
				{ ref: 'bullet:3', action: 'must', reason: 'c' }
			],
			FLOOR,
			undefined,
			1
		);
		expect(adjusted.some((c) => c.vouched)).toBe(false);
		expect(adjusted[2].score).toBe(FLOOR);
		expect(mustsIgnored).toBe(3);
	});

	it('counts a must the model repeats for one line once', () => {
		const { candidates: adjusted, mustsIgnored } = applyModelOpinions(
			[bullet(1, 0.56), bullet(2, 0.3)],
			[
				{ ref: 'bullet:1', action: 'must', reason: 'a' },
				{ ref: 'bullet:1', action: 'must', reason: 'a again' },
				{ ref: 'bullet:2', action: 'must', reason: 'b' }
			],
			FLOOR,
			undefined,
			2
		);
		expect(adjusted.every((c) => c.vouched)).toBe(true);
		expect(mustsIgnored).toBe(0);
	});

	it('lets a must protect a hidden item the run surfaced, never make one eligible', () => {
		// The lift to the floor is what the surfacing bar reads as "add it", and a
		// hidden item keeps the score it had.
		const hidden = bullet(1, 0.45, { visible: false });
		const { candidates: adjusted } = applyModelOpinions(
			[hidden],
			[{ ref: 'bullet:1', action: 'must', reason: 'Mentoring, which the job asks for.' }],
			FLOOR,
			undefined,
			1
		);
		expect(adjusted[0]).toMatchObject({ vouched: true, score: 0.45 });
	});

	it('discards a verdict about a real item it was not shown', () => {
		const { candidates: adjusted, verdicts } = applyModelOpinions(
			[bullet(1, 0.9), bullet(2, 0.9)],
			[
				{ ref: 'bullet:1', action: 'drop', reason: 'Shown, so it counts.' },
				{ ref: 'bullet:2', action: 'drop', reason: 'Never on the shortlist.' }
			],
			FLOOR,
			new Set(['bullet:1'])
		);
		expect(adjusted[0].vetoed).toBe(true);
		expect(adjusted[1]).toEqual(bullet(2, 0.9));
		expect(verdicts.has('bullet:2')).toBe(false);
	});
});

describe('applyVerdictReasons', () => {
	const decision = (action: 'include' | 'exclude', entityId: number, reason: string) => ({
		entityType: OVERRIDE_ENTITIES.achievement,
		entityId,
		action,
		sort: null,
		reason
	});

	it('gives a decision the model wording when they agree', () => {
		const decisions = [decision('exclude', 1, 'trimmed to fit the page')];
		applyVerdictReasons(
			decisions,
			new Map([['bullet:1', { action: 'drop', reason: 'Frontend work, not data engineering.' }]])
		);
		expect(decisions[0].reason).toBe('Frontend work, not data engineering.');
	});

	it('never argues the case for an item it removed', () => {
		// The page budget re-selects after the model has spoken, so a "keep" can
		// still lose its line. Quoting the model's defence beside the exclusion is
		// the document arguing with itself — seen on one application.
		const decisions = [decision('exclude', 1, 'trimmed to fit the page')];
		applyVerdictReasons(
			decisions,
			new Map([['bullet:1', { action: 'keep', reason: 'Shows you ensured uptime.' }]])
		);
		expect(decisions[0].reason).toBe('trimmed to fit the page');
	});

	it('leaves a decision the model said nothing about alone', () => {
		const decisions = [decision('include', 9, 'earned its place on the page for this job')];
		applyVerdictReasons(decisions, new Map());
		expect(decisions[0].reason).toBe('earned its place on the page for this job');
	});

	it('reads a must as agreeing with an include', () => {
		const decisions = [decision('include', 1, 'not on the version this builds on')];
		applyVerdictReasons(
			decisions,
			new Map([['bullet:1', { action: 'must', reason: 'The posting asks for coaching.' }]])
		);
		expect(decisions[0].reason).toBe('The posting asks for coaching.');
	});
});

describe('shortlistFor', () => {
	const dropDecision = (id: number): Decision => ({
		entityType: OVERRIDE_ENTITIES.achievement,
		entityId: id,
		action: 'exclude',
		sort: null,
		reason: 'below floor'
	});
	const lines = (shortlist: { text: string }) => shortlist.text.split('\n');

	it('lists the lines in the order the document prints them', () => {
		// So the model reads a role at a time and can see what each one keeps.
		const candidates = [bullet(1, 0.95), bullet(2, 0.52), bullet(3, 0.05)];
		const shown = lines(shortlistFor(candidates, [dropDecision(3)], FLOOR));
		expect(shown.map((l) => l.split(' | ')[0])).toEqual(['bullet:1', 'bullet:2', 'bullet:3']);
		expect(shown[2]).toMatch(/\| drop$/);
		expect(shown[0]).toMatch(/\| keep$/);
	});

	it('keeps the proposed drops, then what sits nearest the floor, when it must cut', () => {
		// Past the limit the doubtful lines stay; the obvious keeps go first.
		const many = Array.from({ length: 100 }, (_, i) => bullet(i + 1, 0.99 - i * 0.001));
		const doubtful = bullet(500, 0.51);
		const dropped = bullet(501, 0.98);
		const shortlist = shortlistFor([...many, doubtful, dropped], [dropDecision(501)], FLOOR);
		expect(lines(shortlist)).toHaveLength(80);
		expect(shortlist.refs.has('bullet:500')).toBe(true);
		expect(shortlist.refs.has('bullet:501')).toBe(true);
		// The strongest keeps are what went.
		expect(shortlist.refs.has('bullet:1')).toBe(false);
	});

	it('never shows the model a pinned item', () => {
		const skill = bullet(5, 1, { entityType: OVERRIDE_ENTITIES.skill, pinned: true });
		expect(shortlistFor([skill, bullet(1, 0.9)], [], FLOOR).text).not.toContain('skill:5');
	});

	it('says which line is the last on the page naming an asked skill, and by what word', () => {
		// One application: StateKit was held for "Version Control" on
		// "open-sourced on GitHub", and nothing told the review so.
		const shortlist = shortlistFor(
			[
				bullet(1, 0.9, { covers: ['SQL'] }),
				bullet(2, 0.8, {
					covers: ['SQL', 'Version Control'],
					coveredAs: { SQL: 'SQL', 'Version Control': 'GitHub' }
				}),
				bullet(3, 0.3, { covers: ['Mentoring'] })
			],
			[dropDecision(3)],
			FLOOR
		);
		expect(lines(shortlist)).toEqual([
			'bullet:1 | bullet 1 | 0.90 | keep',
			'bullet:2 | bullet 2 | 0.80 | keep, the last line naming Version Control (as "GitHub")',
			'bullet:3 | bullet 3 | 0.30 | drop'
		]);
		expect([...shortlist.heldFor]).toEqual([['bullet:2', ['Version Control']]]);
	});

	it('leaves out a role’s technologies, whose fate no verdict changes', () => {
		// The tech-line rule keeps or drops them on `covers` alone. On application
		// 92 they were 28 of the 40 lines the model was shown.
		const tech = bullet(9, 0, { entityType: OVERRIDE_ENTITIES.technology, chars: 0 });
		const shortlist = shortlistFor([tech, bullet(1, 0.9)], [], FLOOR);
		expect(shortlist.text).not.toContain(':9');
		expect([...shortlist.refs]).toEqual(['bullet:1']);
	});

	it('leaves out a hidden item the run cannot put on the page', () => {
		// Listed as "keep", it told the model the page held a line it did not.
		const belowBar = bullet(2, 0.4, { visible: false });
		const roleHeldForCv = bullet(3, 0.9, {
			visible: false,
			parentVisible: false,
			parentHeldBack: 'template'
		});
		const shortlist = shortlistFor([bullet(1, 0.9), belowBar, roleHeldForCv], [], FLOOR);
		expect([...shortlist.refs]).toEqual(['bullet:1']);
	});

	it('offers a hidden item the run surfaced: keep when it prints, drop when trimmed', () => {
		// A must can still save the trimmed one, so the model sees it.
		const added = bullet(2, 0.7, { visible: false });
		const trimmed = bullet(3, 0.6, { visible: false });
		const include: Decision = {
			entityType: OVERRIDE_ENTITIES.achievement,
			entityId: 2,
			action: 'include',
			sort: null,
			reason: 'surfaced'
		};
		const shown = lines(shortlistFor([added, trimmed], [include], FLOOR));
		expect(shown[0]).toMatch(/^bullet:2 .*\| keep$/);
		expect(shown[1]).toMatch(/^bullet:3 .*\| drop$/);
	});

	it('offers a skill group, so a group about to be dropped can be kept', () => {
		const group = bullet(183, 0.47, {
			entityType: OVERRIDE_ENTITIES.skillCategory,
			parentId: null,
			chars: 0,
			label: 'Databases: PostgreSQL, MySQL'
		});
		const drop: Decision = { ...dropDecision(183), entityType: OVERRIDE_ENTITIES.skillCategory };
		expect(shortlistFor([group], [drop], FLOOR).text).toBe(
			'skillgroup:183 | Databases: PostgreSQL, MySQL | 0.47 | drop'
		);
	});

	it('returns the refs it showed and a must limit to match', () => {
		const shortlist = shortlistFor(
			Array.from({ length: 20 }, (_, i) => bullet(i + 1, 0.6)),
			[],
			FLOOR
		);
		expect(shortlist.refs.size).toBe(20);
		expect(shortlist.mustLimit).toBe(mustLimitFor(20));
	});

	it('flattens whitespace so one candidate is one line', () => {
		const messy = bullet(1, 0.9, { label: 'first line\n\tsecond   line' });
		expect(lines(shortlistFor([messy], [], FLOOR))).toHaveLength(1);
	});

	it('shows the model what an item says, not what it is called', () => {
		// Handed the name alone, the model called a Lit web-components library a
		// "likely unrelated hobby project" — against a job whose frontend is web
		// components. A project's name is the least informative thing about it.
		const project = bullet(7, 0.5, {
			entityType: OVERRIDE_ENTITIES.sideProject,
			label: 'StateKit',
			detail: 'StateKit — Reactive state management library for Lit Web Components.'
		});
		const line = shortlistFor([project], [], FLOOR).text;
		expect(line).toContain('Lit Web Components');
		expect(line.split('\n')).toHaveLength(1);
	});

	it('keeps a long summary from turning the shortlist into a document', () => {
		const project = bullet(7, 0.5, {
			entityType: OVERRIDE_ENTITIES.sideProject,
			label: 'Verbose',
			detail: 'x'.repeat(900)
		});
		expect(shortlistFor([project], [], FLOOR).text.length).toBeLessThan(400);
	});
});

describe('mustLimitFor', () => {
	it('allows about one line in five, never more than eight, never none', () => {
		expect(mustLimitFor(50)).toBe(8);
		expect(mustLimitFor(20)).toBe(4);
		expect(mustLimitFor(3)).toBe(1);
		expect(mustLimitFor(0)).toBe(1);
	});
});

describe('selectionPromptVariables', () => {
	const shortlist = {
		text: 'bullet:1 | x | 0.60 | keep',
		refs: new Set(['bullet:1']),
		mustLimit: 3,
		heldFor: new Map()
	};
	const fill = (
		description: { text: string | null; compacted: boolean },
		required = ['Azure DevOps'],
		preferred = ['Team Coaching']
	) =>
		selectionPromptVariables({
			title: 'Full Stack Automation Engineer',
			company: 'COA',
			description,
			required,
			preferred,
			shortlist
		});

	it('puts the whole posting in, its last line too', () => {
		// The 4,000-character cut ended one application's posting at "Je beschikt
		// over: * Minimaal h", before everything the job asks for.
		const posting = `${'Dit ga je doen. '.repeat(400)}\nErvaring met het coachen van ontwikkelteams is een pré.`;
		const summary = fill({ text: posting, compacted: false })['job.summary'];
		expect(posting.length).toBeGreaterThan(6000);
		expect(summary).toContain('coachen van ontwikkelteams is een pré.');
		expect(summary).not.toContain('shortened');
	});

	it('says when the posting is a shortened copy', () => {
		expect(fill({ text: 'Short version.', compacted: true })['job.summary']).toContain(
			'shortened copy of the posting'
		);
	});

	it('keeps the required and the nice-to-have skills apart', () => {
		const vars = fill({ text: 'x', compacted: false });
		expect(vars['job.skills_required']).toBe('Azure DevOps');
		expect(vars['job.skills_preferred']).toBe('Team Coaching');
		expect(vars.must_limit).toBe('3');
		expect(vars.shortlist).toBe(shortlist.text);
	});

	it('fills every slot of the review prompt, the system half included', () => {
		// The must limit lives in the rules. A slot this does not fill throws here,
		// and outside production it throws in the run too, which skips the review.
		const vars = fill({ text: 'Je bouwt de hele keten.', compacted: false });
		const template = promptTemplates.tailor_resume_selection;
		expect(renderPrompt(template.system_prompt, vars)).toContain('Mark at most 3 lines MUST');
		const user = renderPrompt(template.user_prompt, vars);
		expect(user).toContain('Skills it lists as a plus: Team Coaching');
		expect(user).toContain(shortlist.text);
	});

	it('shows how they asked to be presented, between the job and the shortlist', () => {
		const template = promptTemplates.tailor_resume_selection;
		const vars = selectionPromptVariables({
			title: 'Engineer',
			company: 'Acme Corp',
			description: { text: 'x', compacted: false },
			required: ['Go'],
			preferred: ['Rust'],
			positioning: '\nLead with my open-source work.\n',
			shortlist
		});
		expect(renderPrompt(template.user_prompt, vars)).toContain(
			'as a plus: Rust\n\nLead with my open-source work.\n\nThe shortlist.'
		);
	});

	it('leaves no trace of it when they asked for nothing', () => {
		// The golden set measures the prompt without it, so that has to be the
		// prompt everyone who gave no instruction gets.
		const vars = fill({ text: 'x', compacted: false });
		expect(renderPrompt(promptTemplates.tailor_resume_selection.user_prompt, vars)).toContain(
			'as a plus: Team Coaching\n\nThe shortlist.'
		);
	});

	it('says an empty list is empty rather than leaving a blank', () => {
		const vars = fill({ text: null, compacted: false }, [], []);
		expect(vars['job.skills_required']).toBe('none listed');
		expect(vars['job.skills_preferred']).toBe('none listed');
		expect(vars['job.summary']).toBe('Full Stack Automation Engineer\nCOA');
	});
});

describe('reviewedSelection', () => {
	const candidates = [bullet(1, 0.9), bullet(2, 0.8), bullet(3, 0.2)];
	const options = (budget: number) => ({
		floor: FLOOR,
		minPerParent: 2,
		budgetChars: budget,
		promotionMargin: 0.02
	});
	const prepared: PreparedSelection = {
		candidates,
		ranker: 'semantic',
		floor: FLOOR,
		budgetChars: 300,
		targetPages: 2,
		query: { text: '', skills: [] },
		options,
		deterministic: [],
		shortlist: {
			text: 'x',
			refs: new Set(['bullet:1', 'bullet:2', 'bullet:3']),
			mustLimit: 1,
			heldFor: new Map()
		},
		promptVariables: {},
		takenForGranted: []
	};
	const excluded = (ds: Decision[]) =>
		ds.filter((d) => d.action === 'exclude').map((d) => d.entityId);

	it('leaves the deterministic selection standing without an answer', () => {
		const reviewed = reviewedSelection(prepared, null);
		expect(reviewed.modelReviewed).toBe(false);
		expect(reviewed.select(200)).toEqual(selectForJob(candidates, options(200)));
		expect(reviewedSelection(prepared, { nothing: 'here' }).modelReviewed).toBe(false);
	});

	it('takes a bare array as readily as the object', () => {
		const answer = [{ ref: 'bullet:3', action: 'must', reason: 'Asked for.' }];
		expect(reviewedSelection(prepared, answer).candidates[2].vouched).toBe(true);
		expect(reviewedSelection(prepared, { decisions: answer }).candidates[2].vouched).toBe(true);
	});

	it('cuts something unmarked before the line the review marked essential', () => {
		// Without the review the 0.2 line goes first.
		expect(excluded(reviewedSelection(prepared, null).select(200))).toEqual([3]);
		const reviewed = reviewedSelection(prepared, {
			decisions: [{ ref: 'bullet:3', action: 'must', reason: 'The coaching line.' }]
		});
		expect(excluded(reviewed.select(200))).toEqual([2]);
	});

	it('releases the skill a dropped line was held for, so no other line is held instead', () => {
		const held = [bullet(1, 0.9), bullet(2, 0.8), bullet(3, 0.2, { covers: ['Version Control'] })];
		const answer = {
			decisions: [{ ref: 'bullet:3', action: 'drop', reason: 'Only hosted on GitHub.' }]
		};
		// Not told it was the last line naming the skill, the drop frees nothing:
		// the line waits with the guarantee and the 0.8 line goes for room.
		const untold = reviewedSelection({ ...prepared, candidates: held }, answer);
		expect(untold.released).toEqual([]);
		expect(excluded(untold.select(200))).toEqual([2]);
		const told = reviewedSelection(
			{
				...prepared,
				candidates: held,
				shortlist: { ...prepared.shortlist, heldFor: new Map([['bullet:3', ['Version Control']]]) }
			},
			answer
		);
		expect(told.released).toEqual(['Version Control']);
		expect(excluded(told.select(200))).toEqual([3]);
	});

	it('keeps the review’s reason on every selection it agrees with', () => {
		const reviewed = reviewedSelection(prepared, {
			decisions: [{ ref: 'bullet:2', action: 'drop', reason: 'Nothing this job does.' }]
		});
		for (const budget of [250, 200]) {
			const row = reviewed.select(budget).find((d) => d.entityId === 2);
			expect(row?.reason).toBe('Nothing this job does.');
		}
	});
});
