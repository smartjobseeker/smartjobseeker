import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearPlatformLogoCache, getPlatformLogo, platformHostname } from './platform-logo.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

function respond(status: number, contentType: string, body: Uint8Array = PNG) {
	return vi.fn<typeof fetch>(
		async () => new Response(body as BodyInit, { status, headers: { 'Content-Type': contentType } })
	);
}

describe('platformHostname', () => {
	it('reads the host from a full URL or a bare domain', () => {
		expect(platformHostname('https://www.example.com/jobs/')).toBe('www.example.com');
		expect(platformHostname('example.com')).toBe('example.com');
	});

	it('is null for nothing or nonsense', () => {
		expect(platformHostname(null)).toBeNull();
		expect(platformHostname('')).toBeNull();
		expect(platformHostname('http://')).toBeNull();
	});
});

describe('getPlatformLogo', () => {
	beforeEach(() => clearPlatformLogoCache());

	it('asks the favicon service, and only it, for the hostname', async () => {
		const fetchFn = respond(200, 'image/png');
		const logo = await getPlatformLogo('jobs.example.com', fetchFn);
		expect(logo).toEqual({ body: PNG, contentType: 'image/png' });
		const url = new URL(String(fetchFn.mock.calls[0][0]));
		expect(url.origin).toBe('https://www.google.com');
		expect(url.searchParams.get('domain')).toBe('jobs.example.com');
	});

	it('serves a second request from memory', async () => {
		const fetchFn = respond(200, 'image/png');
		await getPlatformLogo('example.com', fetchFn);
		await getPlatformLogo('EXAMPLE.com', fetchFn);
		expect(fetchFn).toHaveBeenCalledTimes(1);
	});

	it('shares one fetch between requests that arrive together', async () => {
		const fetchFn = respond(200, 'image/png');
		await Promise.all([
			getPlatformLogo('a.example', fetchFn),
			getPlatformLogo('a.example', fetchFn)
		]);
		expect(fetchFn).toHaveBeenCalledTimes(1);
	});

	it('treats the service’s 404 globe as no logo, and remembers that for a day', async () => {
		const fetchFn = respond(404, 'image/png');
		const t0 = 1_000_000;
		expect(await getPlatformLogo('none.example', fetchFn, t0)).toBeNull();
		expect(await getPlatformLogo('none.example', fetchFn, t0 + 60_000)).toBeNull();
		expect(fetchFn).toHaveBeenCalledTimes(1);
		await getPlatformLogo('none.example', fetchFn, t0 + 25 * 60 * 60 * 1000);
		expect(fetchFn).toHaveBeenCalledTimes(2);
	});

	it('refuses an SVG, which our origin would otherwise serve as a document', async () => {
		expect(await getPlatformLogo('svg.example', respond(200, 'image/svg+xml'))).toBeNull();
	});

	it('refuses something that is not an image at all', async () => {
		expect(await getPlatformLogo('html.example', respond(200, 'text/html'))).toBeNull();
	});

	it('refuses an oversized body', async () => {
		const big = new Uint8Array(300 * 1024);
		expect(await getPlatformLogo('big.example', respond(200, 'image/png', big))).toBeNull();
	});

	it('is null, not a throw, when the service cannot be reached', async () => {
		const fetchFn = vi.fn<typeof fetch>(async () => {
			throw new TypeError('fetch failed');
		});
		expect(await getPlatformLogo('down.example', fetchFn)).toBeNull();
	});
});
