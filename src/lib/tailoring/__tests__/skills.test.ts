import { describe, expect, it } from 'vitest';
import { selectForJob, type Candidate } from '..';
import { OVERRIDE_ENTITIES } from '../../version-overrides';
import { OPTS, bullet } from './fixtures';

describe('skill groups', () => {
	const group = (id: number, score: number, over: Partial<Candidate> = {}): Candidate => ({
		entityType: OVERRIDE_ENTITIES.skillCategory,
		entityId: id,
		parentId: null,
		label: `group ${id}: a, b, c`,
		chars: 0,
		visible: true,
		pinned: false,
		score,
		...over
	});

	it('drops a group this job has no use for', () => {
		const decisions = selectForJob(
			[group(1, 0.9), group(2, 0.8), group(3, 0.7), group(4, 0.05)],
			OPTS
		);
		expect(decisions).toEqual([
			expect.objectContaining({
				entityId: 4,
				entityType: OVERRIDE_ENTITIES.skillCategory,
				action: 'exclude'
			})
		]);
	});

	it('never drops a group holding a skill this job requires', () => {
		// The filter reaches the category before the skills inside it, so this
		// would take the required skill off the page with it — even though it is
		// the worst-scoring group of the three and the cap is biting.
		const decisions = selectForJob(
			[group(1, 0.9), group(2, 0.9), group(3, 0.01, { pinned: true })],
			OPTS
		);
		expect(decisions.some((d) => d.entityId === 3)).toBe(false);
	});

	it('keeps a floor of groups, so the section cannot vanish', () => {
		const decisions = selectForJob([group(1, 0.01), group(2, 0.01), group(3, 0.01)], OPTS);
		expect(decisions.filter((d) => d.action === 'exclude')).toHaveLength(1);
	});

	it('keeps every group holding something the job asked for', () => {
		// However badly they score. A document that fits by not mentioning what
		// the job wanted has failed at the thing it was for.
		const decisions = selectForJob(
			[
				group(1, 0.9, { pinned: true }),
				group(2, 0.01, { pinned: true }),
				group(3, 0.01, { pinned: true }),
				group(4, 0.01, { pinned: true }),
				group(5, 0.01)
			],
			OPTS
		);
		expect(decisions.filter((d) => d.action === 'exclude').map((d) => d.entityId)).toEqual([5]);
	});

	it('does not spend the page budget on them', () => {
		// Their chars are zero: a group costs a line either way, and counting it
		// would silently re-tune how much prose survives. So a page with no room
		// left drops exactly what the cap drops, and nothing more.
		const groups = [group(1, 0.9), group(2, 0.9), group(3, 0.9)];
		expect(selectForJob(groups, { ...OPTS, budgetChars: 0 })).toEqual(
			selectForJob(groups, { ...OPTS, budgetChars: 10_000 })
		);
	});

	describe('the group that leads', () => {
		const asks = (...skills: string[]) => ({ covers: skills, pinned: skills.length > 0 });
		const moves = (decisions: ReturnType<typeof selectForJob>) =>
			decisions.filter((d) => d.sort !== null);

		it('moves the group holding clearly more of the job to the front', () => {
			// An AI group listed first, and a Python role that asks for none of it.
			const decisions = selectForJob(
				[group(1, 1, asks()), group(2, 1, asks('Python', 'Django', 'REST APIs')), group(3, 0.6)],
				OPTS
			);
			expect(moves(decisions)).toEqual([
				expect.objectContaining({
					entityType: OVERRIDE_ENTITIES.skillCategory,
					entityId: 2,
					action: 'include',
					sort: 0,
					reason: expect.stringContaining('holds 3 of the skills this job asks for, against 0')
				})
			]);
		});

		it('leaves the applicant order alone over a gap of one skill', () => {
			const decisions = selectForJob(
				[group(1, 1, asks('Python')), group(2, 1, asks('Django', 'REST APIs')), group(3, 0.6)],
				OPTS
			);
			expect(moves(decisions)).toEqual([]);
		});

		it('leaves it alone when the first group already leads, or ties', () => {
			const leads = selectForJob(
				[group(1, 1, asks('LLM', 'RAG', 'Python')), group(2, 1, asks('Python')), group(3, 0.6)],
				OPTS
			);
			expect(moves(leads)).toEqual([]);
			// Two groups level with each other: the earlier of them is the one
			// that would move, never a reshuffle on a tie.
			const tied = selectForJob(
				[group(1, 0.6), group(2, 1, asks('a', 'b')), group(3, 1, asks('c', 'd'))],
				OPTS
			);
			expect(moves(tied).map((d) => d.entityId)).toEqual([2]);
		});

		it('puts the group the job title names first', () => {
			// "Senior Python Developer": the title says what the job is, even where
			// another group holds one more of its listed skills.
			const decisions = selectForJob(
				[
					group(1, 1, asks()),
					group(2, 1, { ...asks('Python'), titledAs: 'Python' }),
					group(3, 1, asks('AWS', 'Linux'))
				],
				OPTS
			);
			expect(moves(decisions)).toEqual([
				expect.objectContaining({
					entityId: 2,
					sort: 0,
					reason: expect.stringContaining('the job title names it (“Python”)')
				})
			]);
		});

		it('keeps a first group the title names, whatever the counts say', () => {
			// "Applied AI Engineer" whose skill lists name only web frameworks.
			const decisions = selectForJob(
				[
					group(1, 1, { ...asks('AI Agents'), titledAs: 'AI' }),
					group(2, 1, asks('FastAPI', 'Django', 'Flask', 'SQL'))
				],
				OPTS
			);
			expect(moves(decisions)).toEqual([]);
		});

		it('does not let the title lift a group the first one outholds', () => {
			const decisions = selectForJob(
				[group(1, 1, asks('a', 'b', 'c')), group(2, 1, { ...asks('d'), titledAs: 'd' })],
				OPTS
			);
			expect(moves(decisions)).toEqual([]);
		});

		it('does nothing when the run has no job skills to count', () => {
			const decisions = selectForJob([group(1, 0.9), group(2, 0.9), group(3, 0.9)], OPTS);
			expect(moves(decisions)).toEqual([]);
		});

		it('measures against the first group that still prints', () => {
			// Group 1 is dropped for this job, so group 2 is what leads the block
			// already, and nothing has to move in front of it.
			const decisions = selectForJob(
				[group(1, 0.05), group(2, 1, asks('a', 'b', 'c')), group(3, 0.6), group(4, 0.6)],
				OPTS
			);
			expect(decisions).toContainEqual(expect.objectContaining({ entityId: 1, action: 'exclude' }));
			expect(moves(decisions)).toEqual([]);
		});

		it('ignores a group held back from the document', () => {
			const decisions = selectForJob(
				[group(1, 0.9), group(2, 0.9, { ...asks('a', 'b', 'c'), visible: false })],
				OPTS
			);
			expect(moves(decisions)).toEqual([]);
		});
	});
});

describe('a role’s tech line', () => {
	const tech = (id: number, roleId: number, label: string, covers?: string[]): Candidate => ({
		entityType: OVERRIDE_ENTITIES.technology,
		entityId: id,
		parentId: roleId,
		label,
		chars: 0,
		visible: true,
		pinned: false,
		score: 0,
		...(covers ? { covers } : {})
	});

	/** A line of `n` entries, the first `covering` of which answer the job. */
	const line = (roleId: number, n: number, covering = 0) =>
		Array.from({ length: n }, (_, i) =>
			tech(roleId * 100 + i, roleId, `tech ${i}`, i < covering ? ['SQL'] : undefined)
		);

	const gone = (ds: ReturnType<typeof selectForJob>) =>
		ds.filter((d) => d.entityType === OVERRIDE_ENTITIES.technology).map((d) => d.entityId);

	/**
	 * A one-entry line on a role of its own, answering the job.
	 *
	 * The pass is skipped when nothing in the run covers anything — that is what
	 * a missing job looks like from inside the selector — so a test about a line
	 * of entirely unasked-for names needs something, somewhere, that was asked
	 * for. Its own line is under the floor and never decided about.
	 */
	const ARMED = tech(999, 9, 'SQL', ['SQL']);

	it('drops what the job names nothing about, once the line is long', () => {
		const decisions = selectForJob(line(1, 10, 3), OPTS);
		// Three answer the job; three more fill the floor; the last four go.
		expect(gone(decisions)).toEqual([106, 107, 108, 109]);
		expect(decisions.every((d) => d.action === 'exclude')).toBe(true);
	});

	it('keeps the names that answer the job first, up to the line’s budget', () => {
		// Half of twenty. All fourteen answer the same skill, so ten of them say it
		// as well as fourteen would.
		const decisions = selectForJob(line(1, 20, 14), OPTS);
		expect(gone(decisions)).toEqual([110, 111, 112, 113, 114, 115, 116, 117, 118, 119]);
	});

	it('keeps the names that rank highest against the posting, after the first three', () => {
		// One application: the AI names sat in the middle of the role's line, and
		// the posting was about them.
		const ranked = line(1, 12, 0).map((t, i) => ({ ...t, score: i < 3 ? 0.1 : 0.5 + i / 100 }));
		// Twelve keep six: the first three, whatever they score, then the best three.
		expect(gone(selectForJob([...ranked, ARMED], OPTS))).toEqual([103, 104, 105, 106, 107, 108]);
	});

	it('keeps a name for each skill the line answers, past the budget if need be', () => {
		const ranked = line(1, 12, 0).map((t, i) => ({ ...t, score: 0.5 + i / 100 }));
		ranked[4] = { ...ranked[4], score: 0.1, covers: ['Kafka'] };
		const decisions = selectForJob([...ranked, ARMED], OPTS);
		expect(gone(decisions)).not.toContain(104);
		expect(gone(decisions)).toHaveLength(5);
	});

	it('ranks on relevance alone, not on what the skill graph ties to the job', () => {
		// The graph tied Tailwind CSS to "Front-end Development" on application
		// 92 and nothing to RAG; a margin for the tie kept the one over the other.
		const ranked = line(1, 8, 0).map((t, i) => ({ ...t, score: i < 3 ? 0.9 : 0.5 }));
		ranked[7] = { ...ranked[7], score: 0.49, covers: ['SQL'] };
		ranked[2] = { ...ranked[2], covers: ['SQL'] };
		// Six of eight: the first three (one answers SQL), then the best three.
		expect(gone(selectForJob(ranked, OPTS))).toEqual([106, 107]);
	});

	it('stops at fourteen, however long the line', () => {
		expect(gone(selectForJob([...line(1, 40, 0), ARMED], OPTS))).toHaveLength(26);
	});

	it('leaves a short line alone entirely', () => {
		// Six names a reader takes in at a glance is not an inventory, and cutting
		// one to four says the role had no stack rather than that it had a focus.
		expect(gone(selectForJob([...line(1, 6, 0), ARMED], OPTS))).toEqual([]);
		expect(gone(selectForJob([...line(1, 5, 0), ARMED], OPTS))).toEqual([]);
	});

	it('breaks a tie in the applicant’s own order', () => {
		// Between two names that rank the same, the order they are written in is
		// the only honest tiebreak.
		expect(gone(selectForJob([...line(1, 9, 0), ARMED], OPTS))).toEqual([106, 107, 108]);
	});

	it('decides per role, not per document', () => {
		const decisions = selectForJob([...line(1, 9, 0), ...line(2, 4, 0), ARMED], OPTS);
		// Role 2's four entries are under the floor and stay whole.
		expect(gone(decisions)).toEqual([106, 107, 108]);
	});

	it('says nothing when there is no job to answer', () => {
		// Nothing covers anything, so every name is equally unasked-for. Emptying
		// each line down to the floor on that basis would be a decision made from
		// the absence of information.
		expect(gone(selectForJob(line(1, 20, 0), OPTS))).toEqual([]);
		// And half of the same twenty go the moment one of them is asked for.
		expect(gone(selectForJob([...line(1, 20, 0), ARMED], OPTS))).toHaveLength(10);
	});

	it('ignores a line the document does not print', () => {
		const hidden = line(1, 12, 1).map((t) => ({ ...t, visible: false }));
		// One covering entry keeps `covers` present in the run, so the pass runs.
		expect(gone(selectForJob(hidden, OPTS))).toEqual([]);
	});

	it('does not spend the page budget on them', () => {
		// Zero chars, like a skill group: the budget is calibrated on prose, and a
		// keyword list priced against it would re-tune how much prose survives.
		const candidates = [...line(1, 8, 1), bullet(1, 10, 0.9), bullet(2, 10, 0.8)];
		expect(selectForJob(candidates, { ...OPTS, budgetChars: 0 })).toEqual(
			selectForJob(candidates, { ...OPTS, budgetChars: 10_000 })
		);
	});

	it('carries its own reason', () => {
		const decisions = selectForJob([...line(1, 8, 0), ARMED], {
			...OPTS,
			technologyDropReason: () => 'this job names nothing this answers'
		});
		const row = decisions.find((d) => d.entityType === OVERRIDE_ENTITIES.technology);
		expect(row?.reason).toBe('this job names nothing this answers');
	});
});
