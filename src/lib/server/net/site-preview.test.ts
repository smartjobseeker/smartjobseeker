import { createServer } from 'node:http';
import type { AddressInfo, LookupFunction } from 'node:net';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** What answers instead of a real site, by address. Unset, the request is made. */
const sites = vi.hoisted(() => ({
	answer: null as null | ((url: string) => { status?: number; headers?: object; body?: string }),
	opened: [] as string[],
	options: [] as { lookup?: LookupFunction }[],
	read: 0
}));
vi.mock('node:http', async (original) => {
	const http = await original<typeof import('node:http')>();
	const request = (url: URL, options: object, done: (res: unknown) => void) => {
		if (!sites.answer) return http.request(url, options, done as never);
		sites.opened.push(url.href);
		sites.options.push(options);
		const {
			status = 200,
			headers = { 'content-type': 'text/html' },
			body = ''
		} = sites.answer(url.href);
		const pieces = function* () {
			for (let at = 0; at < body.length; at += 64 * 1024) {
				sites.read += 64 * 1024;
				yield Buffer.from(body.slice(at, at + 64 * 1024));
			}
		};
		const res = Object.assign(Readable.from(pieces(), { highWaterMark: 1 }), {
			statusCode: status,
			headers
		});
		return { on: () => {}, end: () => done(res) };
	};
	return { ...http, default: { ...http, request }, request };
});

import { fetchSitePreview, readSitePreview } from './site-preview.ts';

describe('readSitePreview', () => {
	it('takes the name the site gives itself over the title of the page', () => {
		expect(
			readSitePreview(`<head><title>Jobs | Acme</title>
				<meta property="og:site_name" content="Acme Jobs">
				<meta name="description" content="  Work\n for   all "></head>`)
		).toEqual({ name: 'Acme Jobs', description: 'Work for all' });
	});

	it('goes by the title, and leaves out what is not there', () => {
		expect(readSitePreview('<title>Acme</title>')).toEqual({ name: 'Acme', description: null });
		expect(readSitePreview('')).toEqual({ name: null, description: null });
	});

	it('gives text, cut off where it is long', () => {
		const { name, description } = readSitePreview(
			`<title>A &lt;b&gt;</title><meta name="description" content="${'word '.repeat(100)}">`
		);
		expect(name).toBe('A <b>');
		expect(description!.length).toBeLessThanOrEqual(240);
		expect(description!.endsWith('…')).toBe(true);
	});
});

describe('fetchSitePreview', () => {
	it('opens nothing on our own network', async () => {
		let asked = 0;
		const server = createServer((_, res) => {
			asked++;
			res.setHeader('content-type', 'text/html').end('<title>Inside</title>');
		});
		await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
		const { port } = server.address() as AddressInfo;
		try {
			for (const address of [
				`http://127.0.0.1:${port}/`,
				`http://localhost:${port}/`,
				'http://169.254.169.254/latest/meta-data/',
				'http://[::1]/',
				'http://user:secret@acme.example/',
				'http://acme.example:8080/',
				'file:///etc/passwd'
			])
				expect(await fetchSitePreview(address), address).toBeNull();
			expect(asked).toBe(0);
		} finally {
			server.close();
		}
	});

	describe('on a site that answers', () => {
		const PAGE = '<head><title>Acme</title></head>';
		const site = (answer: typeof sites.answer) => {
			Object.assign(sites, { answer, opened: [], options: [], read: 0 });
		};
		afterEach(() => site(null));

		it('follows a redirect, and none to an address it would not open', async () => {
			const to = (location: string) => {
				site((url) =>
					url === 'http://acme.example/' ? { status: 302, headers: { location } } : { body: PAGE }
				);
				return fetchSitePreview('http://acme.example/');
			};
			expect(await to('/jobs')).toMatchObject({ name: 'Acme' });
			for (const inside of [
				'http://127.0.0.1/',
				'http://169.254.169.254/latest/meta-data/',
				'http://other.example:6379/',
				'http://user:secret@other.example/'
			]) {
				expect(await to(inside), inside).toBeNull();
				expect(sites.opened).toEqual(['http://acme.example/']);
			}
		});

		it('opens no other port, and signs in nowhere', async () => {
			site(() => ({ body: PAGE }));
			expect(await fetchSitePreview('http://acme.example:8080/')).toBeNull();
			expect(await fetchSitePreview('http://user:secret@acme.example/')).toBeNull();
			expect(sites.opened).toEqual([]);
		});

		it('checks the address a name leads to when it connects', async () => {
			site(() => ({ body: PAGE }));
			await fetchSitePreview('http://acme.example/');
			const { lookup } = sites.options[0];
			const refused = await new Promise((done) => lookup!('localhost', {}, (err) => done(err)));
			expect(refused).toBeInstanceOf(Error);
		});

		it('stops at a site that keeps sending it on', async () => {
			site((url) => ({ status: 302, headers: { location: `${url}x` } }));
			expect(await fetchSitePreview('http://acme.example/')).toBeNull();
			expect(sites.opened).toHaveLength(4);
		});

		it('reads pages only, and not all of a large one', async () => {
			site(() => ({ headers: { 'content-type': 'application/json' }, body: PAGE }));
			expect(await fetchSitePreview('http://acme.example/')).toBeNull();

			site(() => ({ body: `<title>Acme</title>${'x'.repeat(4 * 1024 * 1024)}` }));
			expect(await fetchSitePreview('http://acme.example/')).toMatchObject({ name: 'Acme' });
			expect(sites.read).toBeLessThan(1024 * 1024);
		});
	});
});
