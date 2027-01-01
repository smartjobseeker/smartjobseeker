/** What a new import would find: whose profile it is counted for, and how often. */
import { error } from '@sveltejs/kit';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ counts: vi.fn(), access: vi.fn(), consumeKey: vi.fn() }));
vi.mock('#lib/server/import-tasks/search-preview.ts', () => ({ previewCounts: mocks.counts }));
vi.mock('#lib/server/import-tasks/sites-offered.ts', () => ({
	sitesOffered: async () => [
		{ id: 30, key: 'jobicy', fetch_mode: 'feed' },
		{ id: 16, key: 'linkedin', fetch_mode: 'browser' }
	]
}));
vi.mock('#lib/server/utils/api-helpers.ts', async (original) => ({
	...(await original<object>()),
	requireProfileAccess: mocks.access
}));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	searchPreviewRateLimiter: { consumeKey: mocks.consumeKey, retryAfterSeconds: () => 2 },
	createRateLimitResponse: () => new Response(null, { status: 429 })
}));

import { GET } from '../+server';

const ask = async (keywords: string, user: object | null = { id: 'alex' }) =>
	GET({
		locals: { user },
		params: { id: '101' },
		url: new URL(`https://app.example/?keywords=${encodeURIComponent(keywords)}`)
	} as never);

beforeEach(() => {
	mocks.counts.mockReset().mockResolvedValue(new Map([['jobicy', { jobs: 3 }]]));
	mocks.access.mockReset().mockResolvedValue(undefined);
	mocks.consumeKey.mockReset().mockResolvedValue(true);
});

it('counts on the feeds that are offered, with keywords of a sane length', async () => {
	const response = await ask(' ' + 'x'.repeat(300));
	expect(await response.json()).toEqual({ counts: { 30: { jobs: 3 } } });
	expect(mocks.counts).toHaveBeenCalledWith(101, 'x'.repeat(200), ['jobicy']);
	expect(mocks.consumeKey).toHaveBeenCalledWith('alex');
});

it('counts nothing for a stranger, for another profile, or too often', async () => {
	await expect(ask('python', null)).rejects.toMatchObject({ status: 401 });
	mocks.access.mockImplementationOnce(() => error(403, 'Not yours'));
	await expect(ask('python')).rejects.toMatchObject({ status: 403 });
	mocks.consumeKey.mockResolvedValue(false);
	expect((await ask('python')).status).toBe(429);
	expect(mocks.counts).not.toHaveBeenCalled();
});
