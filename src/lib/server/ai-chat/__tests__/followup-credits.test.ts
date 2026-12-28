/**
 * Sending a changed message again, on the followup route of every text: the
 * versions it would replace stay when no answer comes, for want of credits or
 * because the model failed.
 */
import { error } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { requireCredits, trimVersionsFrom, putVersionsBack, write, updated } = vi.hoisted(() => ({
	requireCredits: vi.fn(),
	trimVersionsFrom: vi.fn(),
	putVersionsBack: vi.fn(),
	write: vi.fn(),
	updated: vi.fn()
}));

const profile = { user_id: 'user-1' };
vi.mock('#lib/server/db/index.ts', () => {
	const db = {
		query: new Proxy(
			{},
			{
				get: () => ({
					findFirst: async () => ({ id: 3, profile_id: 12, ...profile, application: { profile } })
				})
			}
		),
		update: () => ({ set: (values: unknown) => ({ where: async () => void updated(values) }) })
	};
	return { db, dbDirect: db };
});
vi.mock('#lib/server/billing/require-credits.ts', () => ({ requireCredits }));
vi.mock('../entity-versions', async (importOriginal) => ({
	...(await importOriginal<typeof import('../entity-versions')>()),
	trimVersionsFrom,
	putVersionsBack
}));
vi.mock('../ai-generation-status', () => ({
	trackGeneration: (_kind: string, _id: number, _mode: string, work: () => unknown) => work()
}));
vi.mock('../profile-post', () => ({ generateProfilePost: write }));
vi.mock('../profile-post-followup', () => ({ createProfilePostFollowup: write }));
vi.mock('../profile-story', () => ({ generateProfileStory: write }));
vi.mock('../profile-story-followup', () => ({ createProfileStoryFollowup: write }));
vi.mock('../profile-cheatsheet', () => ({ generateProfileCheatSheet: write }));
vi.mock('../profile-cheatsheet-followup', () => ({ createProfileCheatSheetFollowup: write }));
vi.mock('../application-letter', () => ({ generateApplicationLetter: write }));
vi.mock('../application-letter-followup', () => ({ createApplicationLetterFollowup: write }));
vi.mock('../application-question', () => ({ generateApplicationQuestionAnswer: write }));
vi.mock('../application-question-followup', () => ({ createApplicationQuestionFollowup: write }));

const routes = [
	['posts', () => import('../../../../routes/api/ai/posts/[id]/followup/+server')],
	['stories', () => import('../../../../routes/api/ai/stories/[id]/followup/+server')],
	['cheatsheets', () => import('../../../../routes/api/ai/cheatsheets/[id]/followup/+server')],
	['letters', () => import('../../../../routes/api/ai/letters/[id]/followup/+server')],
	['questions', () => import('../../../../routes/api/ai/questions/[id]/followup/+server')]
] as const;

const trail = { kept: [], removed: [{ id: 5 }] };

describe.each(routes)('a changed message on %s', (_what, load) => {
	beforeEach(() => {
		vi.clearAllMocks();
		requireCredits.mockReset().mockResolvedValue(undefined);
		trimVersionsFrom.mockResolvedValue({ existed: true, aiChatId: 7, leftByAi: false, trail });
		putVersionsBack.mockResolvedValue(9);
		write.mockResolvedValue({ success: true });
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
		expect(trimVersionsFrom).not.toHaveBeenCalled();
		expect(updated).not.toHaveBeenCalled();
		expect(write).not.toHaveBeenCalled();
	});

	it('replaces the turn when there are enough', async () => {
		expect((await send()).status).toBe(200);
		expect(requireCredits).toHaveBeenCalledWith('user-1', 5);
		expect(trimVersionsFrom).toHaveBeenCalledOnce();
		expect(updated.mock.calls).toEqual([[{ ai_chat_id: 7 }]]);
		expect(write).toHaveBeenCalledOnce();
		expect(putVersionsBack).not.toHaveBeenCalled();
	});

	it('puts the turn back when no answer comes', async () => {
		write.mockResolvedValue({ success: false, message: 'The model is down' });
		expect((await send()).status).toBe(422);
		expect(putVersionsBack).toHaveBeenCalledWith(expect.anything(), 3, trail);
		expect(updated.mock.calls).toEqual([[{ ai_chat_id: 7 }], [{ ai_chat_id: 9 }]]);
	});

	it('puts back the first turn of a thread, which starts over', async () => {
		trimVersionsFrom.mockResolvedValue({ existed: true, aiChatId: null, leftByAi: true, trail });
		write.mockRejectedValue(new Error('No connection'));
		await expect(send()).rejects.toThrow('No connection');
		expect(updated.mock.calls).toEqual([[{ ai_chat_id: null }], [{ ai_chat_id: 9 }]]);
	});
});
