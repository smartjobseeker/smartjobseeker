import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	open: vi.fn(),
	notify: vi.fn(),
	sender: vi.fn(),
	profile: vi.fn(),
	page: vi.fn(),
	again: vi.fn()
}));
vi.mock('#lib/server/profile/default.ts', () => ({ getProfileForPublicPage: mocks.profile }));
vi.mock('#lib/server/support/tickets.ts', () => ({ openPageReport: mocks.open }));
vi.mock('#lib/server/support/notify.ts', () => ({ notifySupportTeam: mocks.notify }));
vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));
vi.mock('#lib/server/net/forwarded-address.ts', () => ({
	addressNetwork: (address: string) => address,
	clientAddress: () => '203.0.113.7'
}));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	pageReportRateLimiter: { consumeKey: mocks.sender },
	reportedProfileRateLimiter: { consumeKey: mocks.page },
	sameReportRateLimiter: { consumeKey: mocks.again },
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
	mocks.again.mockResolvedValue(true);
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

it('takes a page with a very long address as the page of its profile', async () => {
	const page = `/p/alex-morgan/portfolio/work/role-1-${'a'.repeat(300)}`;
	const url = new URL(`https://jobs.example/report?page=${page}`);
	const event = { url, setHeaders: vi.fn() } as unknown as Parameters<typeof load>[0];
	expect(await load(event)).toEqual({ reportedPage: '/p/alex-morgan' });
	await send({ ...good, page });
	expect(mocks.open.mock.calls[0][0].path).toBe('/p/alex-morgan');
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

it('keeps none of a page that is not there, and does not say so', async () => {
	const there = await send(good);
	mocks.open.mockClear();
	mocks.profile.mockResolvedValue(null);
	expect(await send(good)).toEqual(there);
	expect(mocks.open).not.toHaveBeenCalled();
	// Nor by what a page that is reported many times answers.
	mocks.page.mockResolvedValue(false);
	expect(await send(good)).toMatchObject({ status: 429 });
});

it('takes one a day of a page from one visitor, which costs the page nothing more', async () => {
	mocks.again.mockResolvedValue(false);
	expect(await send(good)).toMatchObject({ status: 429 });
	expect(mocks.again).toHaveBeenCalledWith('203.0.113.7 alex-morgan');
	expect(mocks.page).not.toHaveBeenCalled();
	expect(mocks.open).not.toHaveBeenCalled();
});
