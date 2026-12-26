import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FORMS_FROM_ANYWHERE, isCrossSiteForm } from './cross-site-form';

const OWN = 'https://jobs.example';
const form = 'application/x-www-form-urlencoded';

function request(headers: Record<string, string>, method = 'POST') {
	return new Request(`${OWN}/settings`, { method, headers });
}

describe('isCrossSiteForm', () => {
	it('lets our own pages post, and stops everyone else', () => {
		const from = (origin?: string) =>
			isCrossSiteForm(
				request({ 'content-type': form, ...(origin ? { origin } : {}) }),
				OWN,
				'/(app)/settings'
			);
		expect(from(OWN)).toBe(false);
		expect(from('https://evil.example')).toBe(true);
		expect(from('null')).toBe(true);
		expect(from()).toBe(true);
	});

	it.each([
		'multipart/form-data; boundary=x',
		'text/plain',
		'TEXT/PLAIN;charset=UTF-8',
		'text/ping',
		'application/x-sveltekit-formdata'
	])('counts %s as a form', (type) => {
		expect(isCrossSiteForm(request({ 'content-type': type }), OWN, null)).toBe(true);
	});

	it('counts a body without a type as one, since a browser can send that', () => {
		expect(isCrossSiteForm(request({}), OWN, null)).toBe(true);
	});

	it('leaves JSON to the browser, which asks first, and reads alone', () => {
		expect(isCrossSiteForm(request({ 'content-type': 'application/json' }), OWN, null)).toBe(false);
		expect(isCrossSiteForm(request({}, 'GET'), OWN, null)).toBe(false);
	});

	it('takes a form from anywhere on the listed routes only', () => {
		const post = request({ 'content-type': form });
		for (const route of FORMS_FROM_ANYWHERE) {
			expect(isCrossSiteForm(post, OWN, route), route).toBe(false);
			expect(existsSync(`src/routes${route}/+server.ts`), route).toBe(true);
			// The reason it is safe: nothing there asks who is signed in.
			const source = readFileSync(`src/routes${route}/+server.ts`, 'utf-8');
			expect(source).not.toMatch(/\blocals\b|\bcookies\b/);
		}
		expect(isCrossSiteForm(post, OWN, '/api/oauth/register')).toBe(true);
	});

	// SvelteKit's own check is off because of this one, so this one has to run.
	it('is what the request hook starts with while SvelteKit’s own check is off', () => {
		expect(readFileSync('vite.config.ts', 'utf-8')).toContain("trustedOrigins: ['*']");
		const hook = readFileSync('src/hooks.server.ts', 'utf-8');
		const start = hook.indexOf('export const handle: Handle');
		const check = hook.indexOf('isCrossSiteForm(request, url.origin, route.id)', start);
		expect(check).toBeGreaterThan(start);
		expect(check).toBeLessThan(hook.indexOf('await handleRequest(input)', start));
	});
});
