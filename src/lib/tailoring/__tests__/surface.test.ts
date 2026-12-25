import { describe, expect, it } from 'vitest';
import {
	beyondReach,
	canBringBack,
	canSurface,
	RECENCY_GRACE,
	RECENCY_PENALTY,
	surfaceScore,
	roleFloorFor,
	selectForJob,
	surfaceBar,
	type Candidate
} from '..';
import { OVERRIDE_ENTITIES } from '../../version-overrides';
import { bullet, OPTS } from './fixtures';

describe('surfacing hidden evidence', () => {
	const hidden = (id: number, score: number, over: Partial<Candidate> = {}) =>
		bullet(id, 10, score, { visible: false, ...over });

	it('adds back a hidden bullet that outranks half of what prints', () => {
		// The reported case: a bullet tagged onto the applicant's other versions,
		// hidden here, and the best proof this job has. Before this, tailoring
		// could only ever take things away.
		const decisions = selectForJob(
			[bullet(1, 10, 0.2), bullet(2, 10, 0.3), bullet(3, 10, 0.4), hidden(9, 0.9)],
			OPTS
		);
		expect(decisions).toContainEqual(
			expect.objectContaining({ entityId: 9, action: 'include', sort: null })
		);
	});

	it('leaves a hidden bullet alone when it is not related to the job', () => {
		// The threshold is the relevance floor, which comes from the embedding
		// model. It used to be the median of what the base version prints — so a
		// narrower base raised its own bar and kept more out, which made a generic
		// version's whitelist decide the contents of a per-job document.
		const decisions = selectForJob(
			[bullet(1, 10, 0.8), bullet(2, 10, 0.9), bullet(3, 10, 0.95), hidden(9, 0.2)],
			OPTS
		);
		expect(decisions.some((d) => d.entityId === 9)).toBe(false);
	});

	it('adds a hidden bullet the base outranks, when it is related and there is room', () => {
		// Worse than everything printed and still worth having: the page has room,
		// and "my Django version does not carry this" is not an answer about this
		// job.
		const decisions = selectForJob(
			[bullet(1, 10, 0.8), bullet(2, 10, 0.9), bullet(3, 10, 0.95), hidden(9, 0.4)],
			OPTS
		);
		expect(decisions).toContainEqual(expect.objectContaining({ entityId: 9, action: 'include' }));
	});

	it('will not surface a bullet whose role the document drops', () => {
		// Including it prints nothing — the role is filtered before its bullets,
		// so the decision would claim a change that never happens.
		const decisions = selectForJob(
			[
				bullet(1, 10, 0.2),
				bullet(2, 10, 0.3),
				bullet(3, 10, 0.4),
				hidden(9, 0.9, { parentVisible: false })
			],
			OPTS
		);
		expect(decisions.some((d) => d.entityId === 9)).toBe(false);
	});

	it('lets a CV-only item earn a place on a targeted resume', () => {
		// The tag means "too much detail for a short document" — a judgement about
		// focus, which is the one a targeted resume is entitled to revisit. It
		// still has to outrank half the page, and the budget still charges
		// something weaker for the space.
		const decisions = selectForJob(
			[
				bullet(1, 10, 0.2),
				bullet(2, 10, 0.3),
				bullet(3, 10, 0.4),
				hidden(9, 0.9, { templateHeldBack: true })
			],
			OPTS
		);
		expect(decisions).toContainEqual(expect.objectContaining({ entityId: 9, action: 'include' }));
	});

	it('keeps a side project held off resumes off, unless the review marks it a must', () => {
		const held = (over: Partial<Candidate>): Candidate => ({
			entityType: OVERRIDE_ENTITIES.sideProject,
			entityId: 9,
			parentId: null,
			label: 'Adyengo',
			chars: 100,
			visible: false,
			pinned: false,
			score: 0.9,
			...over
		});
		const included = (c: Candidate) =>
			selectForJob([bullet(1, 10, 0.4), c], OPTS).some(
				(d) => d.entityId === 9 && d.action === 'include'
			);
		expect(included(held({ templateHeldBack: true }))).toBe(false);
		expect(included(held({ profileOnly: true }))).toBe(false);
		expect(included(held({ templateHeldBack: true, vouched: true }))).toBe(true);
		// A version tag says "show it on X", not "keep it off": scored as before.
		expect(included(held({}))).toBe(true);
	});

	it('surfaces everything above the bar when the page has room', () => {
		// There was a cap of three here, on the reasoning that wanting more meant
		// the base was the wrong version. Version tags answer for a CLASS of jobs;
		// tailoring exists because this job is not a class.
		const decisions = selectForJob(
			[
				bullet(1, 10, 0.1),
				bullet(2, 10, 0.2),
				bullet(3, 10, 0.3),
				...[0.9, 0.85, 0.8, 0.75, 0.7].map((score, i) => hidden(10 + i, score))
			],
			OPTS
		);
		const added = decisions.filter((d) => d.action === 'include' && d.entityId >= 10);
		expect(added.map((d) => d.entityId).sort((a, z) => a - z)).toEqual([10, 11, 12, 13, 14]);
	});

	it('makes a surfaced item earn the page like anything else', () => {
		// Room for three. Five want in on top of three the base shows — so the
		// page has to be the limit, and it has to be able to say no to an
		// addition. While surfaced items were exempt from the trim, a document
		// could be gutted to fit its own extras.
		const decisions = selectForJob(
			[
				bullet(1, 10, 0.1, { chars: 100 }),
				bullet(2, 10, 0.2, { chars: 100 }),
				bullet(3, 10, 0.3, { chars: 100 }),
				...[0.9, 0.85, 0.8, 0.75, 0.7].map((score, i) => hidden(10 + i, score, { chars: 100 }))
			],
			{ ...OPTS, budgetChars: 300 }
		);
		const added = decisions
			.filter((d) => d.action === 'include')
			.map((d) => d.entityId)
			.sort((a, z) => a - z);
		// The two weakest additions lost to the page and leave no trace: an
		// include row for an item that never printed is a claim you can check.
		expect(added).toEqual([10, 11, 12]);
		expect(decisions.some((d) => d.entityId === 13)).toBe(false);
		expect(decisions.some((d) => d.entityId === 14)).toBe(false);
	});

	it('does not drop what it just surfaced', () => {
		// It clears the bar by construction, but the page-budget pass must not
		// undo a decision the same run made.
		const decisions = selectForJob(
			[bullet(1, 10, 0.2), bullet(2, 10, 0.3), bullet(3, 10, 0.4), hidden(9, 0.9)],
			{ ...OPTS, budgetChars: 1 }
		);
		expect(decisions.some((d) => d.entityId === 9 && d.action === 'exclude')).toBe(false);
	});
});

describe('surfaceBar', () => {
	it('is the median of what prints, never below the floor', () => {
		const candidates = [bullet(1, 10, 0.2), bullet(2, 10, 0.6), bullet(3, 10, 0.8)];
		expect(surfaceBar(candidates, 0.1)).toBeCloseTo(0.6);
		expect(surfaceBar(candidates, 0.9)).toBeCloseTo(0.9);
	});

	it('ignores what the document does not print', () => {
		const candidates = [bullet(1, 10, 0.6), bullet(2, 10, 0.01, { visible: false })];
		expect(surfaceBar(candidates, 0)).toBeCloseTo(0.6);
	});

	it('falls back to the floor when nothing prints', () => {
		expect(surfaceBar([], 0.5)).toBe(0.5);
	});
});

describe('canSurface', () => {
	it('passes a hidden bullet on a role the document prints', () => {
		expect(canSurface(bullet(1, 10, 0.9, { visible: false, parentVisible: true }))).toBe(true);
	});

	it('refuses one whose role the document leaves out', () => {
		// The role is filtered before its bullets are, so showing the bullet is not
		// something an override can do — and offering it is worse than silence.
		expect(canSurface(bullet(1, 10, 0.9, { visible: false, parentVisible: false }))).toBe(false);
	});

	it('treats a missing parent as nothing to worry about', () => {
		expect(canSurface(bullet(1, 10, 0.9, { visible: false }))).toBe(true);
	});

	it('says nothing about what already prints', () => {
		expect(canSurface(bullet(1, 10, 0.9))).toBe(false);
	});

	it('refuses what is not droppable, which is what surfacing is defined over', () => {
		expect(
			canSurface({
				entityType: OVERRIDE_ENTITIES.skill,
				entityId: 1,
				parentId: null,
				label: 'Django',
				chars: 10,
				visible: false,
				pinned: false,
				score: 0.9
			})
		).toBe(false);
	});
});

describe('surfacing respects the parent', () => {
	it("leaves a hidden role's bullet out of the diff however relevant it is", () => {
		const decisions = selectForJob(
			[
				bullet(1, 10, 0.4),
				bullet(2, 10, 0.5),
				// Off the resume because its role is, not because of its own tags.
				bullet(3, 11, 0.99, { visible: false, parentVisible: false })
			],
			OPTS
		);
		expect(decisions.some((d) => d.entityId === 3)).toBe(false);
	});
});

describe('canBringBack', () => {
	const onHiddenRole = (over: Partial<Candidate>) =>
		bullet(1, 10, 0.9, { visible: false, parentVisible: false, ...over });

	it('reaches a bullet whose role is hidden only by a version tag', () => {
		// "Show this on X" is not a statement about this document, and a run can
		// write the role's include in the same pass — which is the only reason
		// canSurface refuses the same item.
		expect(canBringBack(onHiddenRole({ parentHeldBack: 'version' }))).toBe(true);
		expect(canSurface(onHiddenRole({ parentHeldBack: 'version' }))).toBe(false);
	});

	it('leaves the applicant their own judgement about a role', () => {
		expect(canBringBack(onHiddenRole({ parentHeldBack: 'template' }))).toBe(false);
		expect(canBringBack(onHiddenRole({ parentHeldBack: 'profile' }))).toBe(false);
	});

	it('never puts the same job on the page twice', () => {
		expect(canBringBack(onHiddenRole({ parentHeldBack: 'alternative' }))).toBe(false);
	});

	it('defaults to the conservative answer when no reason is carried', () => {
		expect(canBringBack(onHiddenRole({}))).toBe(false);
	});

	it('agrees with canSurface about everything else', () => {
		expect(canBringBack(bullet(1, 10, 0.9, { visible: false, parentVisible: true }))).toBe(true);
		expect(canBringBack(bullet(1, 10, 0.9))).toBe(false);
	});
});

describe('bringing a role back with what it holds', () => {
	const role = OVERRIDE_ENTITIES.workExperience;
	const stranded = (over: Partial<Candidate> = {}) =>
		bullet(3, 11, 0.99, {
			visible: false,
			parentVisible: false,
			parentHeldBack: 'version',
			parentType: role,
			...over
		});
	const rowFor = (decisions: ReturnType<typeof selectForJob>, type: string, id: number) =>
		decisions.find((d) => d.entityType === type && d.entityId === id);

	it('includes the role, not just the bullet that earned it', () => {
		// Without the role's own row this is a decision that renders as nothing:
		// the filter meets the role first and never asks about the bullet.
		const decisions = selectForJob([bullet(1, 10, 0.5), bullet(2, 10, 0.5), stranded()], OPTS);
		expect(rowFor(decisions, OVERRIDE_ENTITIES.achievement, 3)?.action).toBe('include');
		expect(rowFor(decisions, role, 11)?.action).toBe('include');
	});

	it('says nothing about a role held off this document on purpose', () => {
		for (const hold of ['template', 'profile', 'alternative'] as const) {
			const decisions = selectForJob(
				[bullet(1, 10, 0.5), bullet(2, 10, 0.5), stranded({ parentHeldBack: hold })],
				OPTS
			);
			expect(rowFor(decisions, OVERRIDE_ENTITIES.achievement, 3)).toBeUndefined();
			expect(rowFor(decisions, role, 11)).toBeUndefined();
		}
	});

	it('spends the page budget on what rides along with the role', () => {
		// A sibling its own tags allow prints the moment the role does. Left out
		// of the budget it would arrive after the page was already full, which is
		// how a two-page document becomes three.
		// Below the floor, so it is not surfaced on its own merits — it is here
		// only because its role is.
		const rides = (id: number, score: number) =>
			bullet(id, 11, score, {
				visible: false,
				parentVisible: false,
				parentHeldBack: 'version',
				parentType: role,
				visibleIfParentShown: true
			});
		const tight = { ...OPTS, budgetChars: 250 };
		const decisions = selectForJob(
			[bullet(1, 10, 0.9), bullet(2, 10, 0.9), stranded(), rides(4, 0.1), rides(5, 0.12)],
			tight
		);
		// It is on the page, so trimming it has to be SAID — unlike an item the
		// base never printed, where an exclusion row would be noise.
		expect(rowFor(decisions, OVERRIDE_ENTITIES.achievement, 4)?.action).toBe('exclude');
	});
});

describe('beyondReach', () => {
	// floor 0.3, and the document's own median sits at 0.6 — the bar this has to
	// clear, the same one the evidence warning uses.
	const FLOOR = 0.3;
	const BAR = 0.6;
	const heldRole = (over: Partial<Candidate> = {}) =>
		bullet(1, 10, 0.9, {
			visible: false,
			parentVisible: false,
			parentHeldBack: 'template',
			parentType: OVERRIDE_ENTITIES.workExperience,
			...over
		});

	it('names a role held off this document that holds strong evidence', () => {
		expect(beyondReach(heldRole(), FLOOR, BAR)).toBe(true);
		expect(beyondReach(heldRole({ parentHeldBack: 'profile' }), FLOOR, BAR)).toBe(true);
	});

	it('asks for the median of what prints, not the floor', () => {
		// 0.45 is "somewhat about this job", which most of a career is. Arguing
		// with a decision on that is how a suggestion becomes noise.
		expect(beyondReach(heldRole({ score: 0.45 }), FLOOR, BAR)).toBe(false);
	});

	it('leaves an old role alone however well it scores', () => {
		// Measured on the profile this was built against: two roles ending in 2011
		// and 2013, named for "promoted to mid-level developer" against a Lead
		// Software Engineer post, on word overlap alone.
		expect(beyondReach(heldRole({ age: 0.66 }), FLOOR, BAR)).toBe(false);
		expect(beyondReach(heldRole({ age: 0.49 }), FLOOR, BAR)).toBe(true);
	});

	it('says nothing about a role a run can simply bring back', () => {
		expect(beyondReach(heldRole({ parentHeldBack: 'version' }), FLOOR, BAR)).toBe(false);
	});

	it('says nothing about an alternative write-up', () => {
		// The job is on the page already, under its other telling.
		expect(beyondReach(heldRole({ parentHeldBack: 'alternative' }), FLOOR, BAR)).toBe(false);
	});

	it('says nothing about what the document already prints', () => {
		expect(beyondReach(bullet(1, 10, 0.9), FLOOR, BAR)).toBe(false);
	});
});

describe('recency', () => {
	it('leaves an undated item alone', () => {
		const c = bullet(1, 10, 0.8);
		expect(surfaceScore(c)).toBeCloseTo(0.8);
	});

	it('discounts an old one, without ever zeroing it', () => {
		expect(surfaceScore(bullet(1, 10, 0.8, { age: 1 }))).toBeCloseTo(0.8 * (1 - RECENCY_PENALTY));
		expect(surfaceScore(bullet(1, 10, 0.8, { age: 1 }))).toBeGreaterThan(0);
	});

	it('leaves recent work untouched, not merely lightly touched', () => {
		// A role that ended last year scores about 0.07 on a twenty-year career,
		// and the lexical ranker's scores are small integers — so "a little" would
		// have been the whole decision at the bar.
		expect(surfaceScore(bullet(1, 10, 2, { age: 0.07 }), 1)).toBe(2);
		expect(surfaceScore(bullet(1, 10, 2, { age: RECENCY_GRACE }), 1)).toBe(2);
	});

	it('charges the margin above the floor, never the whole score', () => {
		// Cosine similarity does not start at zero: the floor is 0.50 and a real
		// job's bar measured 0.55. Charging the whole score took a 0.58 item to
		// 0.435 — under the floor, a veto in all but name.
		const old = bullet(1, 10, 0.58, { age: 1 });
		expect(surfaceScore(old, 0.5)).toBeGreaterThan(0.5);
		expect(surfaceScore(old, 0.5)).toBeCloseTo(0.5 + 0.08 * (1 - RECENCY_PENALTY));
	});

	it('makes age decide who loses the page, not who may compete', () => {
		// Two additions of nearly equal relevance, room for one. Age is the whole
		// difference between them, and the page is where it is spent — a full
		// page is what a resume is, so the choice is which item, not how many.
		const decisions = selectForJob(
			[
				bullet(1, 10, 0.9, { chars: 100 }),
				bullet(2, 10, 0.9, { chars: 100 }),
				bullet(3, 10, 0.62, { visible: false, chars: 100, age: 0.95 }),
				bullet(4, 10, 0.6, { visible: false, chars: 100, age: 0 })
			],
			{ ...OPTS, budgetChars: 300 }
		);
		const included = decisions.filter((d) => d.action === 'include').map((d) => d.entityId);
		expect(included).toContain(4);
		expect(included).not.toContain(3);
	});

	it('still keeps old work a job is genuinely about', () => {
		const decisions = selectForJob(
			[
				bullet(1, 10, 0.4),
				bullet(2, 10, 0.5),
				bullet(3, 10, 0.6),
				bullet(5, 11, 0.95, { visible: false, age: 0.9 })
			],
			OPTS
		);
		expect(decisions.filter((d) => d.action === 'include').map((d) => d.entityId)).toContain(5);
	});

	it('does not demote what the document already shows', () => {
		// Age is not a reason to drop: the applicant put this bullet on the
		// document, and only the page budget takes things off it.
		const decisions = selectForJob(
			[bullet(1, 10, 0.9, { age: 1 }), bullet(2, 10, 0.9), bullet(3, 10, 0.9)],
			OPTS
		);
		expect(decisions.some((d) => d.action === 'exclude')).toBe(false);
	});

	it('breaks a tie for the page in favour of the newer', () => {
		// Three bullets of equal relevance, room for two: the old one goes.
		const decisions = selectForJob(
			[
				bullet(1, 10, 0.5, { chars: 100, age: 0 }),
				bullet(2, 10, 0.5, { chars: 100, age: 0.1 }),
				bullet(3, 10, 0.5, { chars: 100, age: 0.95 })
			],
			{ ...OPTS, budgetChars: 200 }
		);
		expect(decisions.filter((d) => d.action === 'exclude').map((d) => d.entityId)).toEqual([3]);
	});
});

describe('roleFloorFor', () => {
	it('keeps more of a long, recent role, up to five', () => {
		// Initech: nine and a half years, ended a year and a half ago.
		expect(roleFloorFor(9.5, 0.08)).toBe(5);
		expect(roleFloorFor(4, 0)).toBe(3);
		expect(roleFloorFor(25, 0)).toBe(5);
	});

	it('leaves a short or an old role at the plain minimum', () => {
		expect(roleFloorFor(1.2, 0)).toBe(2);
		expect(roleFloorFor(9.5, 0.6)).toBe(2);
		expect(roleFloorFor(0, 0)).toBe(2);
	});
});
