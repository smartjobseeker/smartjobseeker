/**
 * Tests for GET /api/platforms/[id]/logo
 *
 * The rule under test is who may ask for a site's logo. The answer carries the
 * site's identity, and a draft site another account added is theirs.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	platformsFindFirst: vi.fn(),
	searchTasksFindMany: vi.fn(),
	getPlatformLogo: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			job_platforms: { findFirst: mocks.platformsFindFirst },
			search_tasks: { findMany: mocks.searchTasksFindMany }
		}
	}
}));

vi.mock('drizzle-orm', () => ({
	eq: (_col: unknown, val: unknown) => val
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	job_platforms: { id: 'job_platforms.id' },
	search_tasks: { platform_id: 'search_tasks.platform_id' }
}));

vi.mock('#lib/server/platform-logo.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/platform-logo.ts')>()),
	getPlatformLogo: mocks.getPlatformLogo
}));

import { GET } from '../+server';

type Event = Parameters<typeof GET>[0];
type User = { id: string; is_staff?: boolean } | null;

const ME = 'user-1';
const SOMEONE_ELSE = 'user-2';
const LOGO = { body: new Uint8Array([1, 2, 3]), contentType: 'image/png' };

const published = {
	url: 'https://jobs.example.com/',
	status: 'published',
	created_by_user_id: null
};
const myDraft = { url: 'https://acme.example.com', status: 'draft', created_by_user_id: ME };
const theirDraft = { ...myDraft, created_by_user_id: SOMEONE_ELSE };

function getEvent(user: User = { id: ME }): Event {
	return { params: { id: '7' }, locals: { user, session: null } } as unknown as Event;
}

describe('GET /api/platforms/[id]/logo', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.searchTasksFindMany.mockResolvedValue([]);
		mocks.getPlatformLogo.mockResolvedValue(LOGO);
	});

	it('rejects unauthenticated', async () => {
		await expect(GET(getEvent(null))).rejects.toMatchObject({ status: 401 });
	});

	it('404s when the platform does not exist', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(undefined);
		await expect(GET(getEvent())).rejects.toMatchObject({ status: 404 });
	});

	it('serves a published site’s logo with a week of browser cache', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(published);
		const res = await GET(getEvent());
		expect(res.headers.get('Content-Type')).toBe('image/png');
		expect(res.headers.get('Cache-Control')).toBe('private, max-age=604800');
		expect(new Uint8Array(await res.arrayBuffer())).toEqual(LOGO.body);
		expect(mocks.getPlatformLogo).toHaveBeenCalledWith('jobs.example.com');
	});

	it('serves a draft site to the account that added it', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(myDraft);
		expect((await GET(getEvent())).status).toBe(200);
	});

	it('hides another account’s draft site', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(theirDraft);
		mocks.searchTasksFindMany.mockResolvedValueOnce([
			{ id: 1, profile: { user_id: SOMEONE_ELSE } }
		]);
		await expect(GET(getEvent())).rejects.toMatchObject({ status: 404 });
		expect(mocks.getPlatformLogo).not.toHaveBeenCalled();
	});

	it('serves a draft site a task of this account points at', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(theirDraft);
		mocks.searchTasksFindMany.mockResolvedValueOnce([{ id: 1, profile: { user_id: ME } }]);
		expect((await GET(getEvent())).status).toBe(200);
	});

	it('serves any site to staff', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(theirDraft);
		expect((await GET(getEvent({ id: ME, is_staff: true }))).status).toBe(200);
	});

	it('404s when there is no logo, so the page shows its globe', async () => {
		mocks.platformsFindFirst.mockResolvedValueOnce(published);
		mocks.getPlatformLogo.mockResolvedValueOnce(null);
		await expect(GET(getEvent())).rejects.toMatchObject({ status: 404 });
	});
});
