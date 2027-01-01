import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	open: vi.fn(),
	notify: vi.fn(),
	sender: vi.fn(),
	profile: vi.fn(),
	page: vi.fn()
}));
vi.mock('#lib/server/profile/default.ts', () => ({ getProfileForPublicPage: mocks.profile }));
vi.mock('#lib/server/support/tickets.ts', () => ({ openPageReport: mocks.open }));
vi.mock('#lib/server/support/notify.ts', () => ({ notifySupportTeam: mocks.notify }));
vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));
vi.mock('#lib/server/net/forwarded-address.ts', () => ({ clientAddress: () => '203.0.113.7' }));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	pageReportRateLimiter: { consumeKey: mocks.sender },
	reportedProfileRateLimiter: { consumeKey: mocks.page },
	pageReportsRateLimiter: { consumeKey: async () => true }
}));

import { actions, load } from '../+page.server';

const good = { page: '/p/alex-morgan/portfolio', reason: 'Poses as my bank' };

function send(fields: Record<string, string>) {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	const request = new Request('https://jobs.example/report', { method: 'POST', body });
	return actions.default({ request } as Parameters<typeof actions.default>[0]);
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.sender.mockResolvedValue(true);
	mocks.open.mockResolvedValue(31);
	mocks.profile.mockResolvedValue({ id: 4 });
	mocks.page.mockResolvedValue(true);
});

it('opens a ticket with what is wrong, and tells the admins', async () => {
	expect(await send({ ...good, email: 'sam@example.com' })).toEqual({ reported: true });
	expect(mocks.open).toHaveBeenCalledExactlyOnceWith({
		path: '/p/alex-morgan/portfolio',
		reason: 'Poses as my bank',
		email: 'sam@example.com'
	});
	expect(mocks.notify).toHaveBeenCalledWith(31, 'new', 'report');
});

it.each([
	'https://evil.example/p/x',
	'//evil.example',
	'/admin',
	'/p/x?t=secret',
	'/p/../admin',
	'/p/%2e%2e/admin',
	''
])('takes no other address than a published page: %s', async (page) => {
	expect(await send({ ...good, page })).toMatchObject({ status: 400 });
	const url = new URL('https://jobs.example/report');
	url.searchParams.set('page', page);
	const event = { url, setHeaders: vi.fn() } as unknown as Parameters<typeof load>[0];
	expect(await load(event)).toEqual({ reportedPage: null });
	expect(mocks.open).not.toHaveBeenCalled();
});

it('refuses one without a reason, and too many', async () => {
	expect(await send({ ...good, reason: ' no ' })).toMatchObject({ status: 400 });
	mocks.sender.mockResolvedValue(false);
	expect(await send(good)).toMatchObject({ status: 429 });
	expect(mocks.open).not.toHaveBeenCalled();
});

it('drops what a bot filled in', async () => {
	expect(await send({ ...good, website: 'x' })).toEqual({ reported: true });
	expect(mocks.open).not.toHaveBeenCalled();
});

it('takes reports of a page that is there, and only some a day of each', async () => {
	mocks.profile.mockResolvedValue(null);
	expect(await send(good)).toMatchObject({ status: 400 });
	expect(mocks.page).not.toHaveBeenCalled();
	mocks.profile.mockResolvedValue({ id: 4 });
	mocks.page.mockResolvedValue(false);
	expect(await send(good)).toMatchObject({ status: 429 });
	expect(mocks.page).toHaveBeenCalledWith('alex-morgan');
	expect(mocks.open).not.toHaveBeenCalled();
});
