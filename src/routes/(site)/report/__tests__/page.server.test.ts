import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ notice: vi.fn(), sender: vi.fn(), all: vi.fn() }));
vi.mock('#lib/server/ops/notify.ts', () => ({ sendOpsNotice: mocks.notice }));
vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));
vi.mock('#lib/server/utils/export-url-builder.ts', () => ({
	getBaseUrl: () => 'https://jobs.example/'
}));
vi.mock('#lib/server/net/forwarded-address.ts', () => ({ clientAddress: () => '203.0.113.7' }));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	postReportRateLimiter: { consumeKey: mocks.sender },
	pageReportsRateLimiter: { consumeKey: mocks.all }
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
	mocks.all.mockResolvedValue(true);
});

it('mails the admin what is wrong, with the page to open', async () => {
	expect(await send({ ...good, email: 'sam@example.com' })).toEqual({ reported: true });
	expect(mocks.notice).toHaveBeenCalledExactlyOnceWith({
		subject: 'A public page was reported',
		body: 'Poses as my bank\n\nFrom: sam@example.com',
		link: { url: 'https://jobs.example/p/alex-morgan/portfolio', label: 'Open the page' }
	});
});

it.each(['https://evil.example/p/x', '//evil.example', '/admin', '/p/x?t=secret', ''])(
	'takes no other address than a published page: %s',
	async (page) => {
		expect(await send({ ...good, page })).toMatchObject({ status: 400 });
		const url = new URL('https://jobs.example/report');
		url.searchParams.set('page', page);
		const event = { url, setHeaders: vi.fn() } as unknown as Parameters<typeof load>[0];
		expect(await load(event)).toEqual({ reportedPage: null });
		expect(mocks.notice).not.toHaveBeenCalled();
	}
);

it('refuses one without a reason, and too many', async () => {
	expect(await send({ ...good, reason: ' no ' })).toMatchObject({ status: 400 });
	mocks.all.mockResolvedValue(false);
	expect(await send(good)).toMatchObject({ status: 429 });
	expect(mocks.notice).not.toHaveBeenCalled();
});

it('drops what a bot filled in', async () => {
	expect(await send({ ...good, website: 'x' })).toEqual({ reported: true });
	expect(mocks.notice).not.toHaveBeenCalled();
});
