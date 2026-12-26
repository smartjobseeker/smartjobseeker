/**
 * Unit tests for the shared version-history engine used by application letters
 * and questions. Pure logic over a mocked db — verifies the FK-column keying,
 * the only-if-changed guard, the conversation mapping, and the trim.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

// recordVersion reads the new row's id back, for its version_used score.
const mockInsertValues = vi.fn().mockReturnValue({
	returning: vi.fn().mockResolvedValue([{ id: 1 }])
});
const mockInsert = vi.fn().mockReturnValue({ values: mockInsertValues });
const mockDeleteWhere = vi.fn().mockResolvedValue(undefined);
const mockDelete = vi.fn().mockReturnValue({ where: mockDeleteWhere });
const mockUpdateWhere = vi.fn().mockResolvedValue(undefined);
const mockUpdateSet = vi.fn().mockReturnValue({ where: mockUpdateWhere });
const mockUpdate = vi.fn().mockReturnValue({ set: mockUpdateSet });

// The engine ends a select on `.where()`, on `.orderBy()`, or on `.limit()`
// depending on the query, so every link has to be both awaitable and chainable.
// Rows come from the *terminal* link's queue, so a chain consumes exactly one.
const mockLimit = vi.fn().mockResolvedValue([]);
const mockOrderByRows = vi.fn().mockResolvedValue([]);
const mockWhereRows = vi.fn().mockResolvedValue([]);
type Resolve = (value: unknown) => void;
const mockOrderBy = vi.fn().mockImplementation(() => ({
	limit: mockLimit,
	then: (res: Resolve, rej: Resolve) => mockOrderByRows().then(res, rej)
}));
const mockLock = vi.fn().mockResolvedValue([]);
const mockSelectWhere = vi.fn().mockImplementation(() => ({
	orderBy: mockOrderBy,
	limit: mockLimit,
	for: mockLock,
	then: (res: Resolve, rej: Resolve) => mockWhereRows().then(res, rej)
}));
// buildConversation joins each turn to the ai_chats row that produced it, so
// `.from()` has to offer `.leftJoin()` as well as `.where()`.
const mockLeftJoin = vi.fn().mockReturnValue({ where: mockSelectWhere });
const mockFrom = vi.fn().mockReturnValue({ where: mockSelectWhere, leftJoin: mockLeftJoin });
const mockSelect = vi.fn().mockReturnValue({ from: mockFrom });

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		insert: (...a: unknown[]) => mockInsert(...a),
		delete: (...a: unknown[]) => mockDelete(...a),
		update: (...a: unknown[]) => mockUpdate(...a),
		select: (...a: unknown[]) => mockSelect(...a),
		transaction: (work: (tx: unknown) => Promise<unknown>) =>
			work({
				insert: (...a: unknown[]) => mockInsert(...a),
				delete: (...a: unknown[]) => mockDelete(...a),
				update: (...a: unknown[]) => mockUpdate(...a),
				select: (...a: unknown[]) => mockSelect(...a),
				execute: async () => undefined
			})
	}
}));

vi.mock('drizzle-orm', () => ({
	and: (...a: unknown[]) => ({ and: a }),
	asc: (c: unknown) => ({ asc: c }),
	desc: (c: unknown) => ({ desc: c }),
	eq: (c: unknown, v: unknown) => ({ eq: [c, v] }),
	gt: (c: unknown, v: unknown) => ({ gt: [c, v] }),
	gte: (c: unknown, v: unknown) => ({ gte: [c, v] }),
	lt: (c: unknown, v: unknown) => ({ lt: [c, v] }),
	lte: (c: unknown, v: unknown) => ({ lte: [c, v] }),
	isNotNull: (c: unknown) => ({ isNotNull: c }),
	ne: (c: unknown, v: unknown) => ({ ne: [c, v] }),
	or: (...a: unknown[]) => ({ or: a }),
	inArray: (c: unknown, v: unknown) => ({ inArray: [c, v] }),
	sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({
		sql: String.raw({ raw: strings }, ...values)
	})
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	application_letters: { id: 'al.id', letter_type: 'al.type', content: 'al.content' },
	application_questions: { id: 'aq.id', answer: 'aq.answer' },
	letter_versions: {
		letter: 'lv.letter',
		id: 'lv.id',
		date_created: 'lv.dc',
		content: 'lv.content',
		source: 'lv.source',
		ai_feedback: 'lv.aif',
		user_request: 'lv.ur',
		ai_chat: 'lv.chat',
		final: 'lv.final',
		sent_on: 'lv.sent',
		waiting: 'lv.waiting',
		undecided: 'lv.undecided'
	},
	question_versions: {
		question: 'qv.question',
		id: 'qv.id',
		date_created: 'qv.dc',
		content: 'qv.content',
		source: 'qv.source',
		ai_feedback: 'qv.aif',
		user_request: 'qv.ur',
		ai_chat: 'qv.chat',
		final: 'qv.final',
		sent_on: 'qv.sent',
		waiting: 'qv.waiting',
		undecided: 'qv.undecided'
	},
	story_versions: {
		story: 'sv.story',
		id: 'sv.id',
		date_created: 'sv.dc',
		content: 'sv.content',
		source: 'sv.source',
		ai_feedback: 'sv.aif',
		user_request: 'sv.ur',
		ai_chat: 'sv.chat'
	},
	cheat_sheet_versions: {
		cheat_sheet: 'csv.cheat_sheet',
		id: 'csv.id',
		date_created: 'csv.dc',
		content: 'csv.content',
		source: 'csv.source',
		ai_feedback: 'csv.aif',
		user_request: 'csv.ur',
		ai_chat: 'csv.chat'
	},
	post_versions: {
		post: 'pv.post',
		id: 'pv.id',
		date_created: 'pv.dc',
		content: 'pv.content',
		source: 'pv.source',
		ai_feedback: 'pv.aif',
		user_request: 'pv.ur',
		ai_chat: 'pv.chat'
	},
	ai_chats: {
		id: 'ac.id',
		retrieval: 'ac.retrieval'
	}
}));

const mockScoreGeneration = vi.fn();
let sendsToLangfuse = true;
vi.mock('#lib/server/monitoring/product-scores.ts', () => ({
	scoreGeneration: (...a: unknown[]) => mockScoreGeneration(...a)
}));
vi.mock('#lib/server/monitoring/telemetry.ts', () => ({ sendsToLangfuse: () => sendsToLangfuse }));

import {
	buildConversation,
	ensureBaselineVersion,
	keepTextBeforeTurn,
	LETTER_VERSIONS,
	QUESTION_VERSIONS,
	readVersion,
	recordVersion,
	recordVersionIfChanged,
	reviewedContent,
	deleteVersionEntry,
	scoreVersionUse,
	SentVersionError,
	STORY_VERSIONS,
	syncLiveText,
	trimVersionsAfter,
	trimVersionsFrom,
	UnseenVersionError
} from '../entity-versions';

describe('entity-versions engine', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockOrderByRows.mockResolvedValue([]);
		mockWhereRows.mockResolvedValue([]);
		mockLimit.mockResolvedValue([]);
	});

	it('starts a version a model wrote scored unused, and leaves a hand-written one alone', async () => {
		await recordVersion(LETTER_VERSIONS, {
			entityId: 42,
			content: 'Dear team',
			source: 'ai_generation',
			aiChatId: 9
		});
		await recordVersion(LETTER_VERSIONS, { entityId: 42, content: 'Mine', source: 'manual_edit' });
		expect(mockScoreGeneration).toHaveBeenCalledTimes(1);
		expect(mockScoreGeneration).toHaveBeenCalledWith(9, 'version_used', 'letter_version:1', false);
	});

	it('scores the newest version a model wrote with the text that was used', async () => {
		sendsToLangfuse = true;
		mockOrderByRows.mockResolvedValue([
			{ id: 5, content: 'Dear team,\n\nI build things.', ai_chat: 9 },
			{ id: 3, content: 'An older draft', ai_chat: 8 }
		]);
		scoreVersionUse(LETTER_VERSIONS, 42, 'Dear team,\n\nI build things.');
		scoreVersionUse(LETTER_VERSIONS, 42, 'Typed by hand, never generated');
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(mockScoreGeneration).toHaveBeenCalledTimes(1);
		expect(mockScoreGeneration).toHaveBeenCalledWith(9, 'version_used', 'letter_version:5', true);
	});

	it("keys the insert by the entity's FK column name", async () => {
		await recordVersion(QUESTION_VERSIONS, {
			entityId: 42,
			content: 'hi',
			source: 'manual_edit'
		});
		expect(mockInsertValues).toHaveBeenCalledWith(
			expect.objectContaining({
				question: 42,
				content: 'hi',
				source: 'manual_edit',
				ai_chat: null
			})
		);

		await recordVersion(LETTER_VERSIONS, {
			entityId: 7,
			content: 'yo',
			source: 'ai_generation',
			aiChatId: 3
		});
		expect(mockInsertValues).toHaveBeenLastCalledWith(
			expect.objectContaining({
				letter: 7,
				content: 'yo',
				source: 'ai_generation',
				ai_chat: 3
			})
		);
	});

	it('reads one version only through the entity it hangs off', async () => {
		// The scoping is the whole of this function. Version ids are per TABLE, so
		// a lookup by id alone reaches whatever row that number names — including
		// a version of somebody else's letter. Asserted on the WHERE rather than
		// on the row it returned, because a mock hands back whatever it is given
		// and would pass just as happily without the entity clause.
		mockLimit.mockResolvedValue([
			{ id: 9, content: 'the text', source: 'agent_revision', date_created: null }
		]);

		expect(await readVersion(LETTER_VERSIONS, 7, 9)).toEqual({
			id: 9,
			content: 'the text',
			source: 'agent_revision',
			date: null
		});

		expect(mockSelectWhere).toHaveBeenCalledWith({
			and: [{ eq: ['lv.letter', 7] }, { eq: ['lv.id', 9] }]
		});
	});

	it('answers null for a version the entity does not have', async () => {
		// Not an error and not an empty version: indistinguishable from one that
		// was never there, which is the same answer `readOwnedText` gives for a row
		// outside the profile.
		mockLimit.mockResolvedValue([]);
		expect(await readVersion(QUESTION_VERSIONS, 7, 9)).toBeNull();
	});

	it('records a version only when content changed and is non-empty', async () => {
		// unchanged -> no insert
		expect(
			await recordVersionIfChanged(QUESTION_VERSIONS, {
				entityId: 1,
				newContent: 'same',
				previousContent: 'same',
				source: 'manual_edit'
			})
		).toBe(false);
		// empty new content -> no insert
		expect(
			await recordVersionIfChanged(QUESTION_VERSIONS, {
				entityId: 1,
				newContent: '',
				previousContent: 'old',
				source: 'manual_edit'
			})
		).toBe(false);
		expect(mockInsert).not.toHaveBeenCalled();

		// changed + non-empty -> inserts
		expect(
			await recordVersionIfChanged(QUESTION_VERSIONS, {
				entityId: 1,
				newContent: 'new',
				previousContent: 'old',
				source: 'ai_revision'
			})
		).toBe(true);
		expect(mockInsertValues).toHaveBeenCalledWith(
			expect.objectContaining({
				question: 1,
				content: 'new',
				source: 'ai_revision'
			})
		);
	});

	it('maps version rows into ordered conversation entries', async () => {
		const d = new Date('2026-07-22T10:00:00Z');
		mockOrderByRows.mockResolvedValueOnce([
			{
				id: 5,
				date_created: d,
				content: 'c',
				source: 'ai_review',
				ai_feedback: 'fb',
				user_request: 'req'
			}
		]);
		const convo = await buildConversation(LETTER_VERSIONS, 9);
		expect(convo).toEqual([
			{
				versionId: 5,
				type: 'ai_review',
				content: 'c',
				aiFeedback: 'fb',
				userRequest: 'req',
				date: d
			}
		]);
	});

	it('trims versions after a given id and reports what survives', async () => {
		mockLimit.mockResolvedValueOnce([]).mockResolvedValueOnce([{ content: 'v1' }]);
		const { remainingContent } = await trimVersionsAfter(STORY_VERSIONS, 3, 10, 14);
		expect(mockDelete).toHaveBeenCalledTimes(1);
		expect(mockDeleteWhere).toHaveBeenCalledWith({
			and: [{ eq: ['sv.story', 3] }, { gt: ['sv.id', 10] }, { lte: ['sv.id', 14] }]
		});
		// The rewound-onto version, so a save that changes nothing records nothing.
		expect(remainingContent).toBe('v1');
	});

	describe('trimVersionsFrom', () => {
		it('reports the newest surviving thread pointer, skipping rows without one', async () => {
			mockLimit
				.mockResolvedValueOnce([{ id: 12, source: 'ai_revision' }]) // target
				.mockResolvedValueOnce([]) // nothing the page did not show
				.mockResolvedValueOnce([{ ai_chat: 88 }]) // latest ai_chat
				.mockResolvedValueOnce([{ content: 'v2' }]); // latest content
			const rows = [
				{ id: 11, content: 'v2', source: 'manual_edit' },
				{ id: 12, content: 'v3', source: 'ai_revision' }
			];
			mockOrderByRows.mockResolvedValueOnce(rows);
			const res = await trimVersionsFrom(STORY_VERSIONS, 4, 12, 14);
			expect(res).toEqual({
				existed: true,
				removedSource: 'ai_revision',
				aiChatId: 88,
				remainingContent: 'v2',
				leftByAi: false,
				trail: { kept: [rows[0]], removed: [rows[1]] }
			});
			// The ai_chat lookup filters out rows that carry none — a manual save
			// records a version with no chat, and taking its null would reset the
			// editor to its pre-thread state with the conversation still on screen.
			expect(mockSelectWhere).toHaveBeenCalledWith(
				expect.objectContaining({
					and: expect.arrayContaining([{ isNotNull: 'sv.chat' }])
				})
			);
		});

		it.each([
			[true, ['ai_generation']],
			[true, ['ai_generation', 'ai_revision']],
			[false, ['ai_generation', 'manual_edit']],
			[false, []]
		])('says %s to the row holding only what an AI wrote, after %j', async (left, sources) => {
			mockLimit.mockResolvedValueOnce([{ id: 12, source: 'ai_generation' }]); // target
			mockOrderByRows.mockResolvedValueOnce(
				sources.map((source, i) => ({ id: 12 + i, content: 'A text', source }))
			);
			const res = await trimVersionsFrom(STORY_VERSIONS, 4, 12, 14);
			expect(res).toMatchObject({ remainingContent: null, leftByAi: left });
		});

		it('reports a missing target without deleting anything', async () => {
			mockLimit.mockResolvedValueOnce([]);
			const res = await trimVersionsFrom(STORY_VERSIONS, 4, 99, 14);
			expect(res.existed).toBe(false);
			expect(mockDelete).not.toHaveBeenCalled();
		});
	});

	describe('deleteVersionEntry', () => {
		it("drops the whole turn and rewinds the entity when it held the deleted version's text", async () => {
			mockLimit
				.mockResolvedValueOnce([{ user_request: 'make it shorter' }]) // target
				.mockResolvedValueOnce([]) // nothing the page did not show
				.mockResolvedValueOnce([{ ai_chat: 5 }])
				.mockResolvedValueOnce([{ content: 'older' }]);
			mockWhereRows.mockResolvedValueOnce([{ content: 'the live story' }]);

			const res = await deleteVersionEntry(STORY_VERSIONS, 7, 20, {
				scope: 'turn',
				committedContent: 'the live story',
				lastShownId: 24
			});

			expect(res).toEqual({
				existed: true,
				keptMessage: false,
				aiChatId: 5,
				liveContent: 'older',
				rewind: true
			});
			// A whole-turn delete removes the row itself, so the bound is inclusive.
			expect(mockDeleteWhere).toHaveBeenCalledWith({
				and: [{ eq: ['sv.story', 7] }, { gte: ['sv.id', 20] }, { lte: ['sv.id', 24] }]
			});
			expect(mockUpdate).not.toHaveBeenCalled();
		});

		it("keeps the applicant's message on scope 'response' and clears the reply", async () => {
			mockLimit
				.mockResolvedValueOnce([{ user_request: 'make it shorter' }])
				.mockResolvedValueOnce([]) // nothing the page did not show
				.mockResolvedValueOnce([{ ai_chat: 5 }])
				.mockResolvedValueOnce([{ content: 'older' }]);
			mockWhereRows.mockResolvedValueOnce([{ content: 'the live story' }]);

			const res = await deleteVersionEntry(STORY_VERSIONS, 7, 20, {
				scope: 'response',
				committedContent: 'the live story',
				lastShownId: 24
			});

			expect(res.keptMessage).toBe(true);
			// Only what came *after* is deleted; the turn itself is emptied in place.
			expect(mockDeleteWhere).toHaveBeenCalledWith({
				and: [{ eq: ['sv.story', 7] }, { gt: ['sv.id', 20] }, { lte: ['sv.id', 24] }]
			});
			// Its chat goes with the reply, so the next message chains from the
			// parent turn rather than the response that was just thrown away.
			expect(mockUpdateSet).toHaveBeenCalledWith({
				content: null,
				ai_feedback: null,
				ai_chat: null
			});
		});

		it('falls back to a whole-turn delete when there is no message to keep', async () => {
			mockLimit
				.mockResolvedValueOnce([{ user_request: null }])
				.mockResolvedValueOnce([]) // nothing the page did not show
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce([]);
			mockWhereRows.mockResolvedValueOnce([{ content: null }]);

			const res = await deleteVersionEntry(STORY_VERSIONS, 7, 20, {
				scope: 'response',
				committedContent: null,
				lastShownId: 24
			});

			// The advice turn that started a thread: nothing of the applicant's to
			// preserve, so 'response' and 'turn' are the same delete, and the empty
			// trail hands back a null pointer that resets the editor.
			expect(res).toEqual({
				existed: true,
				keptMessage: false,
				aiChatId: null,
				liveContent: null,
				rewind: false
			});
			expect(mockUpdate).not.toHaveBeenCalled();
		});

		it('leaves a deliberately picked older version alone', async () => {
			mockLimit
				.mockResolvedValueOnce([{ user_request: null }])
				.mockResolvedValueOnce([]) // nothing the page did not show
				.mockResolvedValueOnce([{ ai_chat: 5 }])
				.mockResolvedValueOnce([{ content: 'v3' }]);
			mockWhereRows.mockResolvedValueOnce([{ content: 'v4' }]);

			const res = await deleteVersionEntry(STORY_VERSIONS, 7, 20, {
				scope: 'turn',
				// "Use" put v2 in the entity; deleting v4 must not move it.
				committedContent: 'v2',
				lastShownId: 24
			});
			expect(res.rewind).toBe(false);
		});

		it('reports a missing entry without touching the trail', async () => {
			mockLimit.mockResolvedValueOnce([]);
			const res = await deleteVersionEntry(STORY_VERSIONS, 7, 999, {
				scope: 'turn',
				committedContent: null,
				lastShownId: 24
			});
			expect(res.existed).toBe(false);
			expect(mockDelete).not.toHaveBeenCalled();
		});
	});

	describe('a page that did not show the newest version', () => {
		const removals: [string, (lastShownId: number | undefined) => Promise<unknown>][] = [
			[
				'saving onto an earlier version',
				(shown) => trimVersionsAfter(STORY_VERSIONS, 7, 20, shown)
			],
			['sending a message again', (shown) => trimVersionsFrom(STORY_VERSIONS, 7, 20, shown)],
			[
				'a delete',
				(shown) =>
					deleteVersionEntry(STORY_VERSIONS, 7, 20, {
						scope: 'turn',
						committedContent: null,
						lastShownId: shown
					})
			]
		];

		it.each(removals)('%s removes nothing', async (_, remove) => {
			// Every row asked for is there: the target, and one after the last shown.
			mockLimit.mockResolvedValue([{ id: 25 }]);
			await expect(remove(24)).rejects.toThrow(UnseenVersionError);
			expect(mockSelectWhere).toHaveBeenLastCalledWith({
				and: [{ eq: ['sv.story', 7] }, { gt: ['sv.id', 24] }]
			});
			expect(mockDelete).not.toHaveBeenCalled();
			expect(mockUpdate).not.toHaveBeenCalled();
		});

		it.each(removals)(
			'%s removes nothing when it does not say what it showed',
			async (_, remove) => {
				mockLimit.mockResolvedValue([{ id: 20 }]);
				await expect(remove(undefined)).rejects.toThrow(UnseenVersionError);
				expect(mockDelete).not.toHaveBeenCalled();
			}
		);
	});

	describe('a letter and an answer, whose text follows the marks', () => {
		/** Not blank, and not an app's version that nobody has used or marked. */
		const MAY_BE_TEXT = {
			and: [
				{ sql: "btrim(qv.content,  \t\r\n) <> ''" },
				{
					or: [{ eq: ['qv.waiting', false] }, { eq: ['qv.final', true] }, { isNotNull: 'qv.sent' }]
				}
			]
		};

		it.each(['agent_revision', 'ai_revision', 'ai_review'] as const)(
			'leaves the text alone when an AI writes on one that says something (%s)',
			async (source) => {
				mockLimit
					.mockResolvedValueOnce([{ content: 'Mine.' }]) // what it says
					.mockResolvedValueOnce([{ content: 'Mine.' }]); // what the sync picks
				const written = await recordVersion(QUESTION_VERSIONS, {
					entityId: 7,
					content: 'Theirs.',
					source
				});
				expect(written.waiting).toBe(true);
				expect(mockInsertValues.mock.lastCall?.[0]).toMatchObject({
					waiting: true,
					undecided: true
				});
				expect(mockSelectWhere).toHaveBeenLastCalledWith({
					and: [{ eq: ['qv.question', 7] }, MAY_BE_TEXT]
				});
				expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ answer: 'Mine.' }));
			}
		);

		it('uses it at once on an empty one, and never holds back a story', async () => {
			mockLimit.mockResolvedValueOnce([]).mockResolvedValueOnce([{ content: 'Theirs.' }]);
			const v = { entityId: 7, content: 'Theirs.', source: 'agent_revision' } as const;
			expect((await recordVersion(QUESTION_VERSIONS, v)).waiting).toBe(false);
			// Theirs to decide about still: nothing says they have read it.
			expect(mockInsertValues.mock.lastCall?.[0]).toMatchObject({
				waiting: false,
				undecided: true
			});
			expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ answer: 'Theirs.' }));
			expect((await recordVersion(STORY_VERSIONS, v)).waiting).toBe(false);
			expect(mockInsertValues.mock.lastCall?.[0]).not.toHaveProperty('waiting');
		});

		it('makes what they typed or approved the text at once', async () => {
			for (const v of [
				{ source: 'manual_edit' },
				{ source: 'agent_revision', approved: true }
			] as const) {
				mockLimit.mockResolvedValueOnce([{ content: 'New.' }]);
				const written = await recordVersion(QUESTION_VERSIONS, {
					entityId: 7,
					content: 'New.',
					...v
				});
				expect(written.waiting).toBe(false);
				expect(mockInsertValues.mock.lastCall?.[0]).not.toHaveProperty('waiting');
				expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ answer: 'New.' }));
			}
		});

		it('holds back nothing on a letter that is a cheat sheet', async () => {
			mockLimit.mockResolvedValueOnce([]); // no letter 7 with marks
			const v = { entityId: 7, content: 'Theirs.', source: 'ai_revision' } as const;
			expect((await recordVersion(LETTER_VERSIONS, v)).waiting).toBe(false);
			expect(mockInsertValues.mock.lastCall?.[0]).not.toHaveProperty('undecided');
		});

		it('puts the final version on the row, else the last sent, else the newest', async () => {
			mockLimit.mockResolvedValueOnce([{ content: 'the final one' }]);
			await syncLiveText(QUESTION_VERSIONS, 7);

			expect(mockOrderBy).toHaveBeenCalledWith(
				{ desc: 'qv.final' },
				{ sql: 'qv.sent desc nulls last' },
				{ desc: 'qv.id' }
			);
			expect(mockUpdateSet).toHaveBeenCalledWith(
				expect.objectContaining({ answer: 'the final one' })
			);
		});

		// What it is for is in texts/__tests__/live-text-db.test.ts, which needs a database.
		it('holds the row before it reads which version is the text', async () => {
			mockLock.mockClear();
			mockOrderBy.mockClear();
			await syncLiveText(QUESTION_VERSIONS, 7);
			expect(mockLock).toHaveBeenCalledWith('no key update');
			expect(mockLock.mock.invocationCallOrder[0]).toBeLessThan(
				mockOrderBy.mock.invocationCallOrder[0]
			);
		});

		it('never touches a letter that is a cheat sheet, or a kind without marks', async () => {
			mockLimit.mockResolvedValueOnce([{ content: 'Dear' }]);
			await syncLiveText(LETTER_VERSIONS, 4);
			expect(mockUpdateWhere).toHaveBeenCalledWith({
				and: [{ eq: ['al.id', 4] }, { ne: ['al.type', 'cheat_sheet'] }]
			});

			mockUpdate.mockClear();
			await syncLiveText(STORY_VERSIONS, 4);
			expect(mockUpdate).not.toHaveBeenCalled();
		});

		it('follows a version written, but not a turn that only advised', async () => {
			mockLimit.mockResolvedValueOnce([{ content: 'v2' }]);
			await recordVersion(QUESTION_VERSIONS, { entityId: 7, content: 'v2', source: 'manual_edit' });
			expect(mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ answer: 'v2' }));

			mockUpdate.mockClear();
			await recordVersion(QUESTION_VERSIONS, { entityId: 7, content: null, source: 'ai_advice' });
			expect(mockUpdate).not.toHaveBeenCalled();
		});

		it('takes a blank text for none, so it can never become the text', async () => {
			await recordVersion(QUESTION_VERSIONS, { entityId: 7, content: ' \n', source: 'ai_review' });
			expect(mockInsertValues.mock.lastCall?.[0]).toMatchObject({ content: null });
			expect(mockUpdate).not.toHaveBeenCalled();

			await syncLiveText(QUESTION_VERSIONS, 7);
			expect(mockSelectWhere).toHaveBeenLastCalledWith({
				and: [{ eq: ['qv.question', 7] }, MAY_BE_TEXT]
			});
			// No version with a text: the one on the row has none yet, and stays.
			expect(mockUpdate).not.toHaveBeenCalled();
		});

		it('keeps a text no version holds when the advice beside it is deleted', async () => {
			mockLimit
				.mockResolvedValueOnce([{ user_request: null }]) // the advice turn
				.mockResolvedValueOnce([]) // nothing the page did not show
				.mockResolvedValueOnce([]) // nothing sent
				.mockResolvedValueOnce([]) // no version with a text
				.mockResolvedValueOnce([{ text: 'Pasted.' }]) // what the row says
				.mockResolvedValueOnce([]) // still none, so it becomes one
				.mockResolvedValueOnce([]) // and none was made while it waited for its turn
				.mockResolvedValueOnce([{ content: 'Pasted.' }]);
			await deleteVersionEntry(QUESTION_VERSIONS, 7, 20, {
				scope: 'turn',
				committedContent: 'Pasted.',
				lastShownId: 20
			});
			expect(mockInsertValues.mock.lastCall?.[0]).toMatchObject({
				question: 7,
				content: 'Pasted.'
			});
			expect(mockUpdateSet).toHaveBeenLastCalledWith(
				expect.objectContaining({ answer: 'Pasted.' })
			);
		});

		it('clears the text when its last version is deleted', async () => {
			mockLimit
				.mockResolvedValueOnce([{ user_request: null }])
				.mockResolvedValueOnce([]) // nothing the page did not show
				.mockResolvedValueOnce([]) // nothing sent
				.mockResolvedValueOnce([{ content: 'The only one.' }]);
			await deleteVersionEntry(QUESTION_VERSIONS, 7, 20, {
				scope: 'turn',
				committedContent: 'The only one.',
				lastShownId: 20
			});
			expect(mockUpdateSet).toHaveBeenLastCalledWith(expect.objectContaining({ answer: null }));
		});

		it('refuses every delete that would take a version that was sent', async () => {
			const sent = [{ id: 21 }];
			mockLimit.mockResolvedValueOnce([]).mockResolvedValueOnce(sent);
			await expect(trimVersionsAfter(QUESTION_VERSIONS, 7, 20, 21)).rejects.toThrow(
				SentVersionError
			);
			mockLimit
				.mockResolvedValueOnce([{ id: 20, source: 'ai_revision' }])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce(sent);
			await expect(trimVersionsFrom(QUESTION_VERSIONS, 7, 20, 21)).rejects.toThrow(
				SentVersionError
			);
			mockLimit
				.mockResolvedValueOnce([{ user_request: null }])
				.mockResolvedValueOnce([])
				.mockResolvedValueOnce(sent);
			await expect(
				deleteVersionEntry(QUESTION_VERSIONS, 7, 20, {
					scope: 'turn',
					committedContent: null,
					lastShownId: 21
				})
			).rejects.toThrow(SentVersionError);
			expect(mockDelete).not.toHaveBeenCalled();
		});
	});

	describe('reviewedContent', () => {
		it.each([
			['a review', 'review', 'ai_advice', 'The newest'],
			['the text written from a review', 'apply_advice', 'ai_review', 'The newest'],
			['the text written from advice', 'apply_advice', 'ai_advice', null],
			['a change', 'feedback', 'ai_review', null],
			['a change without a mode', undefined, 'ai_review', null]
		] as const)('for %s', async (_, mode, lastSource, expected) => {
			mockLimit.mockResolvedValue([{ source: lastSource, content: 'The newest' }]);
			expect(await reviewedContent(STORY_VERSIONS, 4, mode)).toBe(expected);
		});
	});

	describe('keepTextBeforeTurn', () => {
		const inserted = () => mockInsertValues.mock.calls.map(([row]) => row);

		it('makes a removed draft the AI’s version again when the turn wrote nothing', async () => {
			await keepTextBeforeTurn(STORY_VERSIONS, 4, 'The draft.', { leftByAi: true, wrote: false });
			expect(inserted()).toEqual([
				expect.objectContaining({ story: 4, content: 'The draft.', source: 'ai_generation' })
			]);
		});

		it('leaves it out when a new draft takes its place, or something was saved meanwhile', async () => {
			await keepTextBeforeTurn(STORY_VERSIONS, 4, 'The draft.', { leftByAi: true, wrote: true });
			mockLimit.mockResolvedValueOnce([{ content: 'Typed meanwhile.' }]);
			await keepTextBeforeTurn(STORY_VERSIONS, 4, 'The draft.', { leftByAi: true, wrote: false });
			expect(inserted()).toEqual([]);
		});

		it('keeps any other text as the applicant’s own', async () => {
			await keepTextBeforeTurn(STORY_VERSIONS, 4, 'Typed.', { wrote: true });
			expect(inserted()).toEqual([
				expect.objectContaining({ story: 4, content: 'Typed.', source: 'manual_edit' })
			]);
		});
	});

	describe('ensureBaselineVersion', () => {
		it('inserts a baseline when content exists and there are no versions yet', async () => {
			mockLimit.mockResolvedValueOnce([]); // no existing versions
			await ensureBaselineVersion(QUESTION_VERSIONS, 5, 'original answer');
			expect(mockInsertValues).toHaveBeenCalledWith(
				expect.objectContaining({
					question: 5,
					content: 'original answer',
					source: 'manual_edit'
				})
			);
		});

		it('goes before advice that is there already, so deleting that leaves the text', async () => {
			const date_created = new Date('2026-12-01T10:00:00Z');
			const advice = { question: 5, content: null, source: 'ai_advice', ai_chat: 7 };
			mockLimit.mockResolvedValueOnce([]);
			mockOrderByRows.mockResolvedValueOnce([
				{ id: 11, date_created, ai_feedback: 'First', ...advice },
				{ id: 12, date_created, ai_feedback: 'Second', ...advice }
			]);
			await ensureBaselineVersion(QUESTION_VERSIONS, 5, 'original answer');

			expect(mockDeleteWhere).toHaveBeenCalledWith({ inArray: ['qv.id', [11, 12]] });
			expect(mockInsertValues.mock.calls.map(([row]) => row)).toEqual([
				{ question: 5, content: 'original answer', source: 'manual_edit', date_created },
				{ date_created, ai_feedback: 'First', ...advice },
				{ date_created, ai_feedback: 'Second', ...advice }
			]);
		});

		it('leaves a version that waits in its place, since requests name it by id', async () => {
			mockLimit.mockResolvedValueOnce([]);
			mockOrderByRows.mockResolvedValueOnce([{ id: 11, content: 'From an app', waiting: true }]);
			await ensureBaselineVersion(QUESTION_VERSIONS, 5, 'original answer');
			expect(mockDelete).not.toHaveBeenCalled();
			expect(mockInsertValues).toHaveBeenCalledTimes(1);
		});

		it('does nothing when a version already exists', async () => {
			mockLimit.mockResolvedValueOnce([{ id: 1 }]); // a version is already present
			await ensureBaselineVersion(LETTER_VERSIONS, 9, 'already versioned');
			expect(mockInsert).not.toHaveBeenCalled();
		});

		it('does nothing when another write made the baseline while this one waited', async () => {
			mockLimit.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 1 }]);
			await ensureBaselineVersion(QUESTION_VERSIONS, 5, 'original answer');
			expect(mockInsert).not.toHaveBeenCalled();
		});

		it('does nothing (and does not query) when there is no content', async () => {
			await ensureBaselineVersion(QUESTION_VERSIONS, 5, null);
			expect(mockSelect).not.toHaveBeenCalled();
			expect(mockInsert).not.toHaveBeenCalled();
		});
	});
});
