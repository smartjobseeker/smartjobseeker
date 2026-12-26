/**
 * Sending a changed message again, on the followup route of every text, for
 * somebody without the credits for it: the versions it would replace stay.
 */
import { error } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { requireCredits, removeReplacedTurn, trackGeneration, updated } = vi.hoisted(() => ({
	requireCredits: vi.fn(),
	removeReplacedTurn: vi.fn(),
	trackGeneration: vi.fn(),
	updated: vi.fn()
}));

const profile = { user_id: 'user-1' };
vi.mock('#lib/server/db/index.ts', () => ({
	db: {},
	dbDirect: {
		query: new Proxy(
			{},
			{
				get: () => ({
					findFirst: async () => ({ id: 3, profile_id: 12, ...profile, application: { profile } })
				})
			}
		),
		update: () => ({ set: (values: unknown) => ({ where: async () => void updated(values) }) })
	}
}));
vi.mock('#lib/server/billing/require-credits.ts', () => ({ requireCredits }));
vi.mock('../replace-turn', () => ({ removeReplacedTurn }));
vi.mock('../ai-generation-status', () => ({ trackGeneration }));
// What writes the answer, never reached here: `trackGeneration` stands in.
vi.mock('../profile-post', () => ({ generateProfilePost: vi.fn() }));
vi.mock('../profile-post-followup', () => ({ createProfilePostFollowup: vi.fn() }));
vi.mock('../profile-story', () => ({ generateProfileStory: vi.fn() }));
vi.mock('../profile-story-followup', () => ({ createProfileStoryFollowup: vi.fn() }));
vi.mock('../profile-cheatsheet', () => ({ generateProfileCheatSheet: vi.fn() }));
vi.mock('../profile-cheatsheet-followup', () => ({ createProfileCheatSheetFollowup: vi.fn() }));
vi.mock('../application-letter', () => ({ generateApplicationLetter: vi.fn() }));
vi.mock('../application-letter-followup', () => ({ createApplicationLetterFollowup: vi.fn() }));
vi.mock('../application-question', () => ({ generateApplicationQuestionAnswer: vi.fn() }));
vi.mock('../application-question-followup', () => ({ createApplicationQuestionFollowup: vi.fn() }));

const routes = [
	['posts', () => import('../../../../routes/api/ai/posts/[id]/followup/+server')],
	['stories', () => import('../../../../routes/api/ai/stories/[id]/followup/+server')],
	['cheatsheets', () => import('../../../../routes/api/ai/cheatsheets/[id]/followup/+server')],
	['letters', () => import('../../../../routes/api/ai/letters/[id]/followup/+server')],
	['questions', () => import('../../../../routes/api/ai/questions/[id]/followup/+server')]
] as const;

describe.each(routes)('a changed message on %s', (_what, load) => {
	beforeEach(() => {
		vi.clearAllMocks();
		requireCredits.mockResolvedValue(undefined);
		removeReplacedTurn.mockResolvedValue({ existed: true, aiChatId: 7, leftByAi: false });
		trackGeneration.mockResolvedValue({ success: true });
	});

	const send = async () => {
		const { POST } = (await load()) as unknown as { POST: (e: unknown) => Promise<Response> };
		return POST({
			params: { id: '3' },
			locals: { user: { id: 'user-1' } },
			request: new Request('https://app.example.com/', {
				method: 'POST',
				body: JSON.stringify({ followupRequest: 'Shorter', replaceVersionId: 5, lastShownId: 8 })
			})
		});
	};

	it('removes nothing when the credits are out', async () => {
		requireCredits.mockImplementation(async () => error(403, 'Out of credits'));
		await expect(send()).rejects.toMatchObject({ status: 403 });
		expect(removeReplacedTurn).not.toHaveBeenCalled();
		expect(updated).not.toHaveBeenCalled();
		expect(trackGeneration).not.toHaveBeenCalled();
	});

	it('replaces the turn when there are enough', async () => {
		expect((await send()).status).toBe(200);
		expect(requireCredits).toHaveBeenCalledWith('user-1', 5);
		expect(removeReplacedTurn).toHaveBeenCalledOnce();
		expect(updated).toHaveBeenCalledWith({ ai_chat_id: 7 });
		expect(trackGeneration).toHaveBeenCalledOnce();
	});
});
