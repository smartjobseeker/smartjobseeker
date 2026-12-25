import { describe, expect, it } from 'vitest';
import {
	HOLD_BACK_PENALTY,
	RECENCY_PENALTY,
	surfaceScore,
	DEFAULT_SELECTION,
	NO_PAGE_LIMIT,
	promotionsFor,
	selectForJob,
	waitsForMust,
	type Candidate
} from './tailoring';
import { OVERRIDE_ENTITIES } from './version-overrides';
import { bullet, OPTS } from './tailoring/__tests__/fixtures';

describe('selectForJob', () => {
	it('returns nothing when everything is relevant and fits', () => {
		const candidates = [bullet(1, 10, 0.8), bullet(2, 10, 0.7), bullet(3, 10, 0.6)];
		expect(selectForJob(candidates, OPTS)).toEqual([]);
	});

	it('includes a required skill the document would hide', () => {
		const candidates: Candidate[] = [
			{
				entityType: OVERRIDE_ENTITIES.skill,
				entityId: 5,
				parentId: 2,
				label: 'Kubernetes',
				chars: 12,
				visible: false,
				pinned: true,
				score: 0.9
			}
		];
		const decisions = selectForJob(candidates, {
			...OPTS,
			pinnedReason: (c) => `this job requires ${c.label}`
		});
		expect(decisions).toEqual([
			{
				entityType: OVERRIDE_ENTITIES.skill,
				entityId: 5,
				action: 'include',
				sort: null,
				reason: 'this job requires Kubernetes'
			}
		]);
	});

	it('keeps an irrelevant bullet when the page has room for it', () => {
		// It used to go on score alone. Dropping it bought nothing — the document
		// was a third of a page either way — and doing that to every weak line is
		// how a 26-item resume became an 8-item one.
		const candidates = [
			bullet(1, 10, 0.9),
			bullet(2, 10, 0.8),
			bullet(3, 10, 0.7),
			bullet(4, 10, 0.05)
		];
		expect(selectForJob(candidates, OPTS)).toEqual([]);
	});

	it('drops the least relevant first once the page is full', () => {
		const candidates = [
			bullet(1, 10, 0.9),
			bullet(2, 10, 0.8),
			bullet(3, 10, 0.7),
			bullet(4, 10, 0.05)
		];
		// Four bullets at 100 chars; room for three.
		const decisions = selectForJob(candidates, { ...OPTS, budgetChars: 320 });
		expect(decisions).toHaveLength(1);
		expect(decisions[0]).toMatchObject({ entityId: 4, action: 'exclude' });
	});

	it('stops trimming as soon as it fits, however weak the rest', () => {
		const candidates = [
			bullet(1, 10, 0.9),
			bullet(2, 10, 0.02),
			bullet(3, 10, 0.01),
			bullet(4, 10, 0.0)
		];
		const decisions = selectForJob(candidates, { ...OPTS, budgetChars: 320 });
		expect(decisions.filter((d) => d.action === 'exclude')).toHaveLength(1);
		expect(decisions[0]).toMatchObject({ entityId: 4 });
	});

	it('never empties a role, however small the page', () => {
		// Every bullet is irrelevant and the page is far too small for them, but a
		// role listed with nothing under it reads as padding — the floor on
		// siblings wins over the page.
		const candidates = [bullet(1, 10, 0.01), bullet(2, 10, 0.01), bullet(3, 10, 0.01)];
		const decisions = selectForJob(candidates, { ...OPTS, budgetChars: 10 });
		expect(decisions.filter((d) => d.action === 'exclude')).toHaveLength(
			candidates.length - DEFAULT_SELECTION.minPerParent
		);
	});

	it('spends the floor only when the page has run out', () => {
		// It is a floor, not a target: three bullets that fit are three bullets.
		const candidates = [bullet(1, 10, 0.01), bullet(2, 10, 0.01), bullet(3, 10, 0.01)];
		expect(selectForJob(candidates, { ...OPTS, budgetChars: 10_000 })).toEqual([]);
	});

	it('never drops a role or an education, however irrelevant', () => {
		// Not a policy check — roles simply are not in the droppable set, so there
		// is no path that emits an exclusion for one.
		const candidates: Candidate[] = [
			{
				entityType: OVERRIDE_ENTITIES.workExperience,
				entityId: 1,
				parentId: null,
				label: 'Bartender',
				chars: 400,
				visible: true,
				pinned: false,
				score: 0
			},
			{
				entityType: OVERRIDE_ENTITIES.education,
				entityId: 2,
				parentId: null,
				label: 'BSc',
				chars: 200,
				visible: true,
				pinned: false,
				score: 0
			}
		];
		expect(selectForJob(candidates, { ...OPTS, budgetChars: 10 })).toEqual([]);
	});

	it('keeps one side project rather than emptying the section', () => {
		const project = (id: number, score: number): Candidate => ({
			entityType: OVERRIDE_ENTITIES.sideProject,
			entityId: id,
			parentId: null,
			label: `project ${id}`,
			chars: 150,
			visible: true,
			pinned: false,
			score
		});
		const decisions = selectForJob([project(1, 0.02), project(2, 0.01)], {
			...OPTS,
			budgetChars: 10
		});
		expect(decisions.filter((d) => d.action === 'exclude')).toHaveLength(1);
	});

	it('trims to the page budget once relevance has had its say', () => {
		const candidates = [
			bullet(1, 10, 0.9, { chars: 500 }),
			bullet(2, 10, 0.8, { chars: 500 }),
			bullet(3, 10, 0.7, { chars: 500 }),
			bullet(4, 10, 0.6, { chars: 500 })
		];
		const decisions = selectForJob(candidates, { ...OPTS, budgetChars: 1500 });
		const excluded = decisions.filter((d) => d.action === 'exclude');
		expect(excluded).toHaveLength(1);
		// The least relevant one goes first, and it says why.
		expect(excluded[0].entityId).toBe(4);
		expect(excluded[0].reason).toContain('trimmed to fit the page');
	});

	it('promotes what speaks to the job instead of re-sorting the whole role', () => {
		// Two rows, not one per bullet: the rest keep the applicant's own order,
		// because orderByOverrides leaves unsorted items behind the sorted ones.
		const candidates = [bullet(1, 10, 0.4), bullet(2, 10, 0.9), bullet(3, 10, 0.6)];
		const decisions = selectForJob(candidates, OPTS);
		expect(decisions.map((d) => [d.entityId, d.sort])).toEqual([
			[2, 0],
			[3, 1]
		]);
		expect(decisions[0].reason).toBe(
			'the most relevant thing you have for this job — moved to the top'
		);
	});

	it('leaves an order alone when relevance barely disagrees with it', () => {
		// Both clear the floor and both are relevant; the difference between them
		// is a hundredth. Moving on that writes "the most relevant thing you have
		// for this job" about a gap nobody could see, and overrules an order the
		// applicant chose — the cap keeps the diff short, this keeps it true.
		const candidates = [bullet(1, 10, 0.55), bullet(2, 10, 0.56), bullet(3, 10, 0.555)];
		expect(selectForJob(candidates, OPTS).filter((d) => d.sort !== null)).toEqual([]);
	});

	it('measures each promotion against what it actually displaces', () => {
		// After bullet 2 moves to the top, position 1 holds bullet 1 — not bullet
		// 2, which has left. Comparing against the original occupant would ask
		// whether 0.6 beats 0.9 and stop, burying the second-best bullet.
		const candidates = [bullet(1, 10, 0.4), bullet(2, 10, 0.9), bullet(3, 10, 0.6)];
		expect(
			selectForJob(candidates, OPTS)
				.filter((d) => d.sort !== null)
				.map((d) => [d.entityId, d.sort])
		).toEqual([
			[2, 0],
			[3, 1]
		]);
	});

	it('promotes more from a long role than from a short one', () => {
		// Two of eleven leaves the third-best thing you did there in fifth place,
		// where a reader who skims the first lines never reaches it.
		expect(promotionsFor(3)).toBe(2);
		expect(promotionsFor(11)).toBe(3);
		expect(promotionsFor(13)).toBe(4);
		// Still a handful of rows, never a re-sort.
		expect(promotionsFor(60)).toBe(4);

		const many = Array.from({ length: 12 }, (_, i) => bullet(i + 1, 10, 0.4));
		const candidates = [...many, bullet(90, 10, 0.9), bullet(91, 10, 0.8), bullet(92, 10, 0.7)];
		const promoted = selectForJob(candidates, OPTS).filter((d) => d.sort !== null);
		expect(promoted.map((d) => d.entityId)).toEqual([90, 91, 92]);
	});

	it('promotes nothing when every bullet is below the relevance floor', () => {
		// Ordering on scores that mean nothing would overrule an order the
		// applicant chose deliberately.
		const candidates = [bullet(1, 10, 0.1), bullet(2, 10, 0.2), bullet(3, 10, 0.15)];
		expect(selectForJob(candidates, OPTS).filter((d) => d.sort !== null)).toEqual([]);
	});

	it('emits no ordering rows when the profile order already leads with the best', () => {
		const candidates = [bullet(1, 10, 0.9), bullet(2, 10, 0.5)];
		expect(selectForJob(candidates, OPTS)).toEqual([]);
	});

	it('does not emit an exclusion for something the base version never printed', () => {
		// It is already absent; a row saying so would be noise in the diff.
		const candidates = [
			bullet(1, 10, 0.9),
			bullet(2, 10, 0.8),
			bullet(3, 10, 0.7),
			bullet(4, 10, 0.01, { visible: false })
		];
		expect(selectForJob(candidates, OPTS)).toEqual([]);
	});
});

describe('a CV, which has no page limit', () => {
	// The same nine lines as each document sees them: 5 is "CV only", 6 is kept
	// off both, 7 and 8 are tagged for another version.
	const lines = (doc: 'cv' | 'resume') => [
		bullet(1, 10, 0.9),
		bullet(2, 10, 0.2),
		bullet(3, 10, 0.3),
		bullet(4, 10, -1.5, { vetoed: true }),
		bullet(5, 10, 0.8, doc === 'cv' ? {} : { visible: false, templateHeldBack: true }),
		bullet(6, 10, 0.95, { visible: false, profileOnly: true }),
		bullet(7, 10, 0.85, { visible: false }),
		bullet(8, 10, -1.5, { visible: false, vetoed: true })
	];
	const printed = (doc: 'cv' | 'resume', budgetChars: number) => {
		const all = lines(doc);
		const rows = selectForJob(all, { ...OPTS, budgetChars });
		const has = (id: number, action: string) =>
			rows.some((d) => d.entityId === id && d.action === action);
		return all
			.filter((c) => (c.visible || has(c.entityId, 'include')) && !has(c.entityId, 'exclude'))
			.map((c) => c.entityId);
	};

	it('loses no line to the job or the review, and gains what fits the job', () => {
		expect(printed('cv', NO_PAGE_LIMIT)).toEqual([1, 2, 3, 4, 5, 7]);
	});

	it('holds everything a resume for the same job prints, however long that one runs', () => {
		const cv = printed('cv', NO_PAGE_LIMIT);
		for (const budget of [100, 250, 400, NO_PAGE_LIMIT]) {
			expect(cv).toEqual(expect.arrayContaining(printed('resume', budget)));
		}
	});
});

describe('what a hold-back costs', () => {
	it('charges a version tag nothing', () => {
		// "This is my Django resume" is an answer for a class of jobs, written
		// before this one existed. Tailoring is the thing that gets to disagree.
		expect(surfaceScore(bullet(1, 10, 0.8, { visible: false }))).toBeCloseTo(0.8);
	});

	it('charges "CV only" a quarter of the margin, and profile-only twice that', () => {
		expect(surfaceScore(bullet(1, 10, 0.8, { templateHeldBack: true }), 0.5)).toBeCloseTo(
			0.5 + 0.3 * (1 - HOLD_BACK_PENALTY.template)
		);
		expect(surfaceScore(bullet(1, 10, 0.8, { profileOnly: true }), 0.5)).toBeCloseTo(
			0.5 + 0.3 * (1 - HOLD_BACK_PENALTY.profile)
		);
	});

	it('takes the stronger statement when an item makes both', () => {
		// Profile-only is stored as the !resume + !cv pair, so it reads as a
		// template hold-back too. It is the more emphatic of the two.
		const both = bullet(1, 10, 0.8, { profileOnly: true, templateHeldBack: true });
		expect(surfaceScore(both, 0.5)).toBeCloseTo(0.5 + 0.3 * (1 - HOLD_BACK_PENALTY.profile));
	});

	it('compounds with age rather than replacing it', () => {
		const c = bullet(1, 10, 0.8, { templateHeldBack: true, age: 1 });
		expect(surfaceScore(c, 0.5)).toBeCloseTo(
			0.5 + 0.3 * (1 - RECENCY_PENALTY) * (1 - HOLD_BACK_PENALTY.template)
		);
	});

	it('never drops an item below the floor, whatever it is tagged', () => {
		const c = bullet(1, 10, 0.9, { profileOnly: true, age: 1 });
		expect(surfaceScore(c, 0.5)).toBeGreaterThanOrEqual(0.5);
	});

	it('leaves a sub-floor item where it is rather than lifting it', () => {
		// Charging a margin it never earned would return the floor itself, which
		// clears a bar sitting on the floor — a penalty that promotes.
		const c = bullet(1, 10, 0.468, { age: 0.42 });
		expect(surfaceScore(c, 0.5)).toBeCloseTo(0.468);
	});

	it('never vetoes: a job that is about the held-back thing still gets it', () => {
		const decisions = selectForJob(
			[
				bullet(1, 10, 0.3),
				bullet(2, 10, 0.4),
				bullet(3, 10, 0.5),
				bullet(9, 10, 0.99, { visible: false, templateHeldBack: true })
			],
			OPTS
		);
		expect(decisions).toContainEqual(expect.objectContaining({ entityId: 9, action: 'include' }));
	});

	it('brings a bullet kept off every document back only on the review’s must', () => {
		const held = bullet(9, 10, 0.99, { visible: false, profileOnly: true });
		const added = (c: Candidate) =>
			selectForJob([bullet(1, 10, 0.3), bullet(2, 10, 0.4), c], OPTS).some(
				(d) => d.entityId === 9 && d.action === 'include'
			);
		expect(added(held)).toBe(false);
		expect(added({ ...held, vouched: true })).toBe(true);
	});
});

describe('coverage — the last line naming a required skill', () => {
	const excluded = (ds: ReturnType<typeof selectForJob>) =>
		ds.filter((d) => d.action === 'exclude').map((d) => d.entityId);

	it('drops something cheaper before the only line naming a required skill', () => {
		// Two bullets, both droppable, both on the page. The one the ranker likes
		// LESS is the only evidence for a skill the job asked for by name.
		const candidates = [
			bullet(1, 10, 0.9),
			bullet(2, 10, 0.1, { covers: ['SQL'] }),
			bullet(3, 10, 0.8),
			bullet(4, 10, 0.7)
		];
		const dropped = excluded(selectForJob(candidates, { ...OPTS, budgetChars: 300 }));
		expect(dropped).toContain(4);
		expect(dropped).not.toContain(2);
	});

	it('protects only the LAST one, so a second line naming it is ordinary', () => {
		// Both name SQL, so neither is the last evidence while the other survives —
		// which is what stops a common requirement protecting half a career.
		const candidates = [
			bullet(1, 10, 0.9),
			bullet(2, 10, 0.1, { covers: ['SQL'] }),
			bullet(3, 10, 0.2, { covers: ['SQL'] }),
			bullet(4, 10, 0.8)
		];
		const decisions = selectForJob(candidates, { ...OPTS, budgetChars: 300 });
		const dropped = excluded(decisions);
		expect(dropped).toContain(2);
		expect(dropped).not.toContain(3);
		// And its reason does not claim it was the last: bullet 3 still names SQL.
		// One application had "the last line naming" on five lines for one skill.
		const reason = decisions.find((d) => d.entityId === 2)?.reason ?? '';
		expect(reason).not.toContain('the last line');
		expect(reason).toContain('another line still names SQL');
	});

	it('gives the page the last word when nothing cheaper is left', () => {
		// A guarantee that could overflow the document would move the failure
		// somewhere the applicant cannot see it.
		const candidates = [
			bullet(1, 10, 0.5, { covers: ['SQL'] }),
			bullet(2, 10, 0.4, { covers: ['Python'] }),
			bullet(3, 10, 0.3, { covers: ['APIs'] })
		];
		const dropped = excluded(selectForJob(candidates, { ...OPTS, budgetChars: 100 }));
		expect(dropped.length).toBeGreaterThan(0);
	});

	it('says which requirement it gave up when it has to drop one', () => {
		// Every bullet is the last evidence for something, so the first pass skips
		// them all and the page forces the second one. Three, because minPerParent
		// keeps two and there has to be a third for the budget to take.
		const decisions = selectForJob(
			[
				bullet(1, 10, 0.9, { covers: ['Django'] }),
				bullet(2, 10, 0.8, { covers: ['APIs'] }),
				bullet(3, 10, 0.2, { covers: ['SQL', 'Python'] })
			],
			{ ...OPTS, budgetChars: 100 }
		);
		const row = decisions.find((d) => d.entityId === 3 && d.action === 'exclude');
		expect(row?.reason).toContain('SQL and Python');
	});

	it('leaves documents with no job to compare against untouched', () => {
		// `covers` is unset when there are no required skills, and an unset field
		// must behave exactly as it did before the guarantee existed.
		const candidates = [bullet(1, 10, 0.9), bullet(2, 10, 0.1), bullet(3, 10, 0.8)];
		const dropped = excluded(selectForJob(candidates, { ...OPTS, budgetChars: 200 }));
		expect(dropped).toContain(2);
		expect(dropped).not.toContain(1);
	});
});

describe('a role’s floor', () => {
	const excluded = (ds: ReturnType<typeof selectForJob>) =>
		ds.filter((d) => d.action === 'exclude').map((d) => d.entityId);

	it('holds a long role at its floor when a newer one reads more like the posting', () => {
		// Six lines from a long role scoring under four from a short one, on a
		// page with room for seven. By score alone the long role went to two.
		const long = [1, 2, 3, 4, 5, 6].map((id) => bullet(id, 8, 0.5 + id / 100, { roleFloor: 5 }));
		const short = [11, 12, 13, 14].map((id) => bullet(id, 232, 0.6 + id / 100));
		const dropped = excluded(selectForJob([...long, ...short], { ...OPTS, budgetChars: 700 }));
		expect(dropped.filter((id) => id < 10)).toEqual([1]);
		expect(dropped.filter((id) => id > 10)).toEqual([11, 12]);
	});
});

describe('a role’s projects', () => {
	const project = (id: number, roleId: number, score: number, over: Partial<Candidate> = {}) =>
		bullet(id, roleId, score, { entityType: OVERRIDE_ENTITIES.roleProject, ...over });
	const excluded = (ds: ReturnType<typeof selectForJob>, type: string) =>
		ds.filter((d) => d.action === 'exclude' && d.entityType === type).map((d) => d.entityId);

	it('can all go, while the bullets beside them keep the role’s minimum', () => {
		// Two bullets and two projects on one role, and room for two items. Counted
		// together the role would keep its two by keeping whichever scored best;
		// counted apart the projects go and the bullets stay.
		const candidates = [
			bullet(1, 10, 0.4),
			bullet(2, 10, 0.4),
			project(1, 10, 0.9),
			project(2, 10, 0.8)
		];
		const decisions = selectForJob(candidates, { ...OPTS, budgetChars: 200 });
		expect(excluded(decisions, OVERRIDE_ENTITIES.roleProject)).toEqual([2, 1]);
		expect(excluded(decisions, OVERRIDE_ENTITIES.achievement)).toEqual([]);
	});

	it('is promoted among the role’s projects, not into its bullets', () => {
		const candidates = [
			bullet(1, 10, 0.5),
			bullet(2, 10, 0.5),
			project(3, 10, 0.5),
			project(4, 10, 0.9)
		];
		const moved = selectForJob(candidates, OPTS).filter((d) => d.sort !== null);
		expect(moved).toEqual([
			expect.objectContaining({ entityType: OVERRIDE_ENTITIES.roleProject, entityId: 4, sort: 0 })
		]);
	});

	it('waits for the review’s must when the applicant keeps it off documents', () => {
		expect(waitsForMust(project(1, 10, 0.9, { visible: false, profileOnly: true }))).toBe(true);
		expect(waitsForMust(project(1, 10, 0.9, { visible: false }))).toBe(false);
		const held = project(1, 10, 0.9, { visible: false, profileOnly: true });
		const room = { ...OPTS, budgetChars: 10_000 };
		expect(selectForJob([bullet(1, 10, 0.5), held], room)).toEqual([]);
		expect(selectForJob([bullet(1, 10, 0.5), { ...held, vouched: true }], room)).toEqual([
			expect.objectContaining({ entityType: OVERRIDE_ENTITIES.roleProject, action: 'include' })
		]);
	});
});

describe('what the review marked essential', () => {
	const excluded = (ds: ReturnType<typeof selectForJob>) =>
		ds.filter((d) => d.action === 'exclude').map((d) => d.entityId);

	it('cuts an unmarked line before a marked one the ranker likes less', () => {
		// One application: "Led a distributed development team" at 0.56 went for
		// space, on a job that lists team coaching as a plus.
		const candidates = [
			bullet(1, 10, 0.9),
			bullet(2, 10, 0.2, { vouched: true }),
			bullet(3, 10, 0.8),
			bullet(4, 10, 0.7)
		];
		const dropped = excluded(selectForJob(candidates, { ...OPTS, budgetChars: 300 }));
		expect(dropped).toEqual([4]);
	});

	it('still gives the page the last word, and says what it gave up', () => {
		const decisions = selectForJob(
			[
				bullet(1, 10, 0.9, { vouched: true }),
				bullet(2, 10, 0.8, { vouched: true }),
				bullet(3, 10, 0.2, { vouched: true })
			],
			{ ...OPTS, budgetChars: 100 }
		);
		const row = decisions.find((d) => d.action === 'exclude');
		expect(row?.entityId).toBe(3);
		expect(row?.reason).toContain('marked essential for this job');
	});

	it('never takes a role under its minimum to make room', () => {
		// The deferred pass used to drop without asking canDrop again, so a page
		// tight enough could empty a role. Two is the floor, page or no page.
		const decisions = selectForJob(
			[
				bullet(1, 10, 0.9, { vouched: true }),
				bullet(2, 10, 0.8, { covers: ['SQL'] }),
				bullet(3, 10, 0.2, { vouched: true })
			],
			{ ...OPTS, budgetChars: 0 }
		);
		expect(excluded(decisions)).toHaveLength(1);
	});

	it('does not quote a vetoed line’s sunk score as its relevance', () => {
		// "off-topic for this job (-1.00)" was the model's verdict wearing the
		// ranker's number.
		const decisions = selectForJob(
			[bullet(1, 10, 0.9), bullet(2, 10, 0.8), bullet(3, 10, -1, { vetoed: true })],
			{ ...OPTS, budgetChars: 200 }
		);
		const row = decisions.find((d) => d.entityId === 3);
		expect(row?.reason).toBe('the review judged it no help for this job');
	});
});

describe('what counts as evidence for a requirement', () => {
	it('does not let a keyword list stand in for the line that proves it', () => {
		// `covers` is set on anything whose words name a requirement, and a skill
		// CATEGORY's label lists every skill in the group — so on one application
		// all seven requirements had a non-prose candidate naming them and the
		// last-evidence guarantee never fired once. A list is the claim; a bullet
		// is the evidence.
		const candidates: Candidate[] = [
			bullet(1, 10, 0.9),
			bullet(2, 10, 0.1, { covers: ['SQL'] }),
			bullet(3, 10, 0.8),
			bullet(4, 10, 0.7),
			{
				entityType: OVERRIDE_ENTITIES.skillCategory,
				entityId: 50,
				parentId: null,
				label: 'Databases: PostgreSQL, SQL, Redis',
				chars: 0,
				visible: true,
				pinned: true,
				score: 0.9,
				covers: ['SQL']
			}
		];
		const dropped = selectForJob(candidates, { ...OPTS, budgetChars: 300 })
			.filter((d) => d.action === 'exclude')
			.map((d) => d.entityId);
		expect(dropped).not.toContain(2);
		expect(dropped).toContain(4);
	});
});
