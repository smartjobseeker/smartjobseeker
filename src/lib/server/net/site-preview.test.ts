import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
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
});
