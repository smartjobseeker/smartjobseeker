/**
 * The conversation reaches the model as real turns.
 *
 * Covers the wiring the per-entity followup suites don't: that each surface
 * loads its version trail and hands it to createFollowupAiChat as messages —
 * on the REVIEW path as well as the revision path. Reviews used to see nothing
 * of the conversation on three of the four surfaces, so "AI review" would
 * re-suggest things the applicant had already decided against.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockHistoryRows = vi.fn().mockResolvedValue([]);
const mockUpdateWhere = vi.fn().mockResolvedValue({});
const mockUpdateSet = vi.fn().mockReturnValue({ where: mockUpdateWhere });

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: {
			application_letters: { findFirst: vi.fn() },
			letter_versions: { findFirst: vi.fn() },
			application_questions: { findFirst: vi.fn() },
			question_versions: { findFirst: vi.fn() },
			project_stories: { findFirst: vi.fn() },
			cheat_sheets: { findFirst: vi.fn() }
		},
		update: () => ({ set: mockUpdateSet })
	},
	// The conversation replay reads the version trail through dbDirect.
	dbDirect: {
		select: () => ({
			from: () => ({ where: () => ({ orderBy: mockHistoryRows }) })
		})
	}
}));

vi.mock('#lib/server/ai-chat/create-followup.ts', () => ({
	createFollowupAiChat: vi.fn()
}));

vi.mock('#lib/server/ai-chat/entity-versions.ts', () => ({
	LETTER_VERSIONS: { fkName: 'letter', table: {}, fk: {}, id: {} },
	QUESTION_VERSIONS: { fkName: 'question', table: {}, fk: {}, id: {} },
	STORY_VERSIONS: { fkName: 'story', table: {}, fk: {}, id: {} },
	CHEATSHEET_VERSIONS: { fkName: 'cheat_sheet', table: {}, fk: {}, id: {} },
	canBeText: vi.fn(),
	canBeRevised: vi.fn(),
	recordVersion: vi.fn().mockResolvedValue(undefined),
	ensureBaselineVersion: vi.fn().mockResolvedValue(undefined),
	latestContent: vi.fn().mockResolvedValue(null),
	reviewedContent: vi.fn().mockResolvedValue(null)
}));

vi.mock('#lib/server/ai-chat/application-activity.ts', () => ({
	applicationActivityText: vi.fn().mockResolvedValue('')
}));

vi.mock('drizzle-orm', () => ({
	eq: vi.fn((_c: unknown, v: unknown) => v),
	and: vi.fn((...a: unknown[]) => a),
	asc: vi.fn(),
	desc: vi.fn(),
	isNotNull: vi.fn()
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	application_letters: {},
	letter_versions: {},
	application_questions: {},
	question_versions: {},
	project_stories: {},
	story_versions: {},
	cheat_sheets: {},
	cheat_sheet_versions: {}
}));

import { db } from '#lib/server/db/index.ts';
import { createFollowupAiChat } from '#lib/server/ai-chat/create-followup.ts';
import { createApplicationLetterFollowup } from '../ai-chat/application-letter-followup';
import { createApplicationQuestionFollowup } from '../ai-chat/application-question-followup';
import { createProfileStoryFollowup } from '../ai-chat/profile-story-followup';
import { createProfileCheatSheetFollowup } from '../ai-chat/profile-cheatsheet-followup';
import { findFirst } from './db-mocks';

/** A thread where advice was given and agreed, but never applied to a draft. */
const TRAIL = [
	{
		user_request: null,
		ai_feedback: 'First pass.',
		content: 'Draft one.',
		source: 'ai_generation'
	},
	{
		user_request: 'Lead with the intro.',
		ai_feedback: 'Good idea — the intro seeds the follow-ups.',
		content: null,
		source: 'ai_advice'
	}
];

/**
 * Options handed to createFollowupAiChat by the most recent call.
 *
 * The parameter is optional on the real signature, and `historyMessages` with
 * it; every caller under test passes both, so assert that here rather than at
 * each assertion below.
 */
function lastOptions() {
	const calls = vi.mocked(createFollowupAiChat).mock.calls;
	const options = calls[calls.length - 1]?.[2];
	if (!options?.historyMessages) throw new Error('last call carried no historyMessages');
	return { ...options, historyMessages: options.historyMessages };
}

describe('followup conversation replay', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockHistoryRows.mockResolvedValue(TRAIL);
		vi.mocked(createFollowupAiChat).mockResolvedValue({
			success: true,
			message: 'ok',
			aiChat: {
				id: 2,
				profile_id: 1,
				system_prompt: 'sys',
				user_prompt: 'user',
				full_prompt: null,
				response: '{"feedback":"done","text":null}',
				date_created: null,
				date_updated: null
			}
		});
		findFirst(db.query.application_letters).mockResolvedValue({
			id: 1,
			ai_chat_id: 1,
			letter_type: 'cover_letter',
			content: 'Draft one.',
			application: { id: 7, job: { title: 'Engineer' } }
		});
		findFirst(db.query.letter_versions).mockResolvedValue({
			content: 'Draft one.'
		});
		findFirst(db.query.application_questions).mockResolvedValue({
			id: 1,
			ai_chat_id: 1,
			question: 'Why us?',
			answer: 'Draft one.',
			application: { id: 7, job: { title: 'Engineer' } }
		});
		findFirst(db.query.question_versions).mockResolvedValue({
			content: 'Draft one.'
		});
		findFirst(db.query.project_stories).mockResolvedValue({
			id: 1,
			ai_chat_id: 1,
			title: 'A migration',
			category: 'technical',
			situation: 'S',
			task: 'T',
			action: 'A',
			result: 'R',
			reflection: null
		});
		findFirst(db.query.cheat_sheets).mockResolvedValue({
			id: 1,
			ai_chat_id: 1,
			title: 'System design',
			content: 'Draft one.'
		});
	});

	const surfaces = [
		{ name: 'letter', run: createApplicationLetterFollowup },
		{ name: 'question answer', run: createApplicationQuestionFollowup },
		{ name: 'STAR story', run: createProfileStoryFollowup },
		{ name: 'prep sheet', run: createProfileCheatSheetFollowup }
	] as const;

	for (const { name, run } of surfaces) {
		it(`replays the thread when revising a ${name}`, async () => {
			await run(1, 'Now write it', true, true);

			const { historyMessages, customVariables } = lastOptions();
			expect(historyMessages.map((m) => m.role)).toEqual([
				'user',
				'assistant',
				'user',
				'assistant'
			]);
			expect(historyMessages[2].content).toBe('Lead with the intro.');
			// The signal the model was missing: advice that never reached a draft.
			expect(historyMessages[3].content).toContain('Advice only');
			// No longer smuggled into the prompt as recapped prose.
			expect(customVariables?.conversationHistory).toBeUndefined();
		});

		it(`replays the thread when reviewing a ${name}`, async () => {
			await run(1, 'Please review', true, false, 'review');

			const { historyMessages, customVariables } = lastOptions();
			expect(historyMessages.length).toBeGreaterThan(0);
			expect(historyMessages[2].content).toBe('Lead with the intro.');
			// Letters used to carry the history in the free-text brief slot; that
			// slot belongs to the applicant's own instructions again.
			expect(customVariables?.additionalContext ?? '').toBe('');
		});
	}

	it('sends no history for a thread with no versions yet', async () => {
		mockHistoryRows.mockResolvedValue([]);

		await createApplicationLetterFollowup(1, 'Write it', true, true);

		expect(lastOptions().historyMessages).toEqual([]);
	});
});
