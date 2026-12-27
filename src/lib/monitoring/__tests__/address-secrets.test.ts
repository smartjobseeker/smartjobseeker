/**
 * No working link in an error report, from either side. The last two groups run
 * what `Sentry.init` is really given, so a filter nobody passed on fails here.
 */
import type { Breadcrumb, ErrorEvent } from '@sentry/sveltekit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eventWithoutAddressSecrets, withoutAddressSecrets } from '../address-secrets';

type InitOptions = {
	beforeSend: (event: ErrorEvent) => ErrorEvent | null;
	beforeBreadcrumb: (breadcrumb: Breadcrumb) => Breadcrumb | null;
};

const mocks = vi.hoisted(() => ({ init: vi.fn(), handleErrorWithSentry: vi.fn() }));
vi.mock('@sentry/sveltekit', () => mocks);
vi.mock('$app/env/public', () => ({ PUBLIC_SENTRY_DSN: 'https://key@sentry.example.com/1' }));

const HOST = 'https://app.example.com';

describe('withoutAddressSecrets', () => {
	it.each([
		[`${HOST}/p/jane/s/SECRET`, `${HOST}/p/jane/s/…`],
		[`${HOST}/p/jane/s/SECRET/more`, `${HOST}/p/jane/s/…/more`],
		['/invite/SECRET', '/invite/…'],
		['/demo/SECRET', '/demo/…'],
		['/reset-password/SECRET', '/reset-password/…'],
		[`${HOST}/p/jane/cv.pdf?t=SECRET`, `${HOST}/p/jane/cv.pdf`],
		[
			'https://api.telegram.org/bot123:SECRET-a_b/sendMessage',
			'https://api.telegram.org/bot…/sendMessage'
		],
		[
			'https://api.telegram.org/bot123%3ASECRET/sendMessage',
			'https://api.telegram.org/bot…/sendMessage'
		],
		['/login?next=%2Finvite%2FSECRET#top', '/login']
	])('cuts %s', (address, expected) => {
		expect(withoutAddressSecrets(address)).toBe(expected);
	});

	it('cuts an address inside a sentence and keeps the sentence', () => {
		expect(
			withoutAddressSecrets(`Failed to fetch "${HOST}/a?t=SECRET" (from /invite/SECRET)`)
		).toBe(`Failed to fetch "${HOST}/a" (from /invite/…)`);
	});

	it.each([
		'/jobs/12',
		'/applications/3/texts/9',
		'/bots/12',
		'Is it on? Yes',
		'a ? b : c',
		'/invite',
		''
	])('leaves %j alone', (text) => {
		expect(withoutAddressSecrets(text)).toBe(text);
	});
});

function eventFullOfSecrets(): ErrorEvent {
	return {
		type: undefined,
		message: 'at /invite/SECRET',
		transaction: '/invite/SECRET',
		tags: { url: `${HOST}/invite/SECRET` },
		request: {
			url: `${HOST}/p/jane/s/SECRET`,
			query_string: 't=SECRET',
			headers: { Referer: `${HOST}/p/jane/cv.pdf?t=SECRET`, 'User-Agent': 'Firefox' }
		},
		breadcrumbs: [
			{ category: 'navigation', data: { from: '/invite/SECRET', to: '/home' } },
			{
				category: 'http',
				data: { url: `${HOST}/x`, 'http.query': '?t=SECRET', 'url.query': 'SECRET' }
			},
			{
				category: 'http',
				data: { url: 'https://api.telegram.org/bot123:SECRET/sendMessage', status_code: 429 }
			}
		],
		contexts: { custom: { metadata: { link: '/demo/SECRET' } } },
		extra: { url: '/p/jane/s/SECRET' },
		exception: {
			values: [
				{
					type: 'TypeError',
					value: 'No page at /invite/SECRET',
					stacktrace: {
						frames: [{ filename: '/invite/SECRET', abs_path: `${HOST}/invite/SECRET`, lineno: 4 }]
					}
				}
			]
		}
	};
}

describe('eventWithoutAddressSecrets', () => {
	it('leaves no token in any part of the event, and keeps the rest', () => {
		const event = eventWithoutAddressSecrets(eventFullOfSecrets());

		expect(JSON.stringify(event)).not.toContain('SECRET');
		expect(event.request?.url).toBe(`${HOST}/p/jane/s/…`);
		expect(event.request?.headers?.['User-Agent']).toBe('Firefox');
		expect(event.breadcrumbs?.[0].data).toEqual({ from: '/invite/…', to: '/home' });
		expect(event.exception?.values?.[0].stacktrace?.frames?.[0].lineno).toBe(4);
	});
});

function expectBothFilters({ beforeSend, beforeBreadcrumb }: InitOptions) {
	expect(JSON.stringify(beforeSend(eventFullOfSecrets()))).not.toContain('SECRET');
	expect(beforeBreadcrumb({ category: 'console', message: 'to jane@example.com' })).toBeNull();
	const ours = { message: 'Retry attempt 1/3 after 1000ms' };
	expect(beforeBreadcrumb(ours)).toBe(ours);
}

describe('what Sentry is started with', () => {
	beforeEach(() => {
		vi.resetModules();
		mocks.init.mockClear();
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
	});

	it('has both filters on the server and in the worker', async () => {
		vi.stubEnv('SENTRY_DSN', 'https://key@sentry.example.com/1');
		const { initSentry } = await import('#lib/server/monitoring/sentry.ts');
		initSentry('worker');
		expectBothFilters(mocks.init.mock.calls[0][0]);
	});

	it('has both filters in the browser', async () => {
		vi.stubGlobal('window', { location: { hostname: 'app.example.com' } });
		await import('../../../hooks.client');
		expectBothFilters(mocks.init.mock.calls[0][0]);
	});
});
