/**
 * The Umami wrapper's event data.
 *
 * `track()` grew an optional data argument for the funnel events. The property
 * worth pinning is that an event without data is still sent with ONE argument:
 * Umami treats `track(name, undefined)` the same today, but every existing
 * event name was recorded through the one-argument call and there is no reason
 * to find out whether a future script version agrees.
 */
import { readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env', () => ({ browser: true }));

const umamiTrack = vi.fn();

beforeEach(() => {
	vi.resetModules();
	umamiTrack.mockReset();
	vi.stubGlobal('window', { umami: { track: umamiTrack } });
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('track', () => {
	it('sends a bare event with exactly one argument', async () => {
		const { track } = await import('../analytics');

		track('signup_submitted');

		expect(umamiTrack).toHaveBeenCalledTimes(1);
		expect(umamiTrack.mock.calls[0]).toEqual(['signup_submitted']);
	});

	it('passes event data through when given', async () => {
		const { track } = await import('../analytics');

		track('pricing_plan_clicked', { plan: 'hunter', next: 'signup' });

		expect(umamiTrack).toHaveBeenCalledWith('pricing_plan_clicked', {
			plan: 'hunter',
			next: 'signup'
		});
	});

	it('never lets an analytics failure reach the caller', async () => {
		umamiTrack.mockImplementation(() => {
			throw new Error('blocked');
		});
		const { track } = await import('../analytics');

		expect(() => track('signup_completed', { from: 'test' })).not.toThrow();
	});
});

describe('what the statistics keep of an address (SEC-015)', () => {
	const at = (path: string) => new URL(path, 'https://app.example.com');

	it('counts no visit to a page its address opens', async () => {
		const { countsVisit } = await import('../analytics');

		expect(countsVisit('/p/[slug]/(document)/s/[token]', at('/p/alex/s/SECRET'))).toBe(false);
		expect(countsVisit('/(auth)/invite/[token]', at('/invite/SECRET'))).toBe(false);
		expect(countsVisit('/p/[slug]/portfolio', at('/p/alex/portfolio?t=SECRET'))).toBe(false);
		expect(countsVisit('/p/[slug]/portfolio', at('/p/alex/portfolio?lang=nl'))).toBe(true);
		expect(countsVisit(null, at('/nowhere'))).toBe(true);
	});

	it('sends nothing for such a page reached from another one', async () => {
		const { countedPayload } = await import('../analytics');

		expect(countedPayload('event', { url: at('/p/alex/s/SECRET').href })).toBeNull();
		expect(countedPayload('event', { url: '/invite/SECRET' })).toBeNull();
	});

	it('drops the query and keeps what names a campaign', async () => {
		const { countedPayload } = await import('../analytics');

		expect(
			countedPayload('event', {
				url: at('/signup/invite?token=SECRET&utm_source=news#SECRET').href,
				referrer: at('/invite/SECRET?t=SECRET').href,
				title: 'Sign up'
			})
		).toEqual({
			url: 'https://app.example.com/signup/invite?utm_source=news',
			referrer: 'https://app.example.com/invite/…'
		});
		expect(countedPayload('event', { url: '/jobs?next=%2Fdemo%2FSECRET' })).toEqual({
			url: '/jobs'
		});
	});

	it('leaves out what says whose page it is', async () => {
		const { countedPayload } = await import('../analytics');
		const kept = (path: string) =>
			countedPayload('event', { url: `http://10.0.0.7:3000${path}` })?.url.slice(20);

		expect(kept('/applications/102/texts/7#letter')).toBe('/applications/…/texts/…');
		expect(kept('/admin/users/WxYzAbCd')).toBe('/admin/users/…');
		expect(kept('/blog/my-first-post')).toBe('/blog/…');
		expect(kept('/profile/work-experience')).toBe('/profile/work-experience');
		expect(kept('/guide/devices')).toBe('/guide/devices');
	});

	it('does so on every page with something of its own in the address', async () => {
		const { countedPayload } = await import('../analytics');
		const fill = (param: string) => (/id$/i.test(param) ? '1234' : 'alex-morgan');
		const routes = (readdirSync('src/routes', { recursive: true }) as string[])
			.filter((file) => /\[.+\+page\.svelte$/.test(file))
			.map((file) => `/${file.replace(/\/\+page\.svelte$/, '').replace(/\([^)]+\)\//g, '')}`)
			// The guide's chapters are ours, and a token's page is not counted at all.
			.filter((route) => route !== '/guide/[slug]' && !route.includes('[token]'));

		expect(routes.length).toBeGreaterThan(20);
		for (const route of routes) {
			const url = route.replace(/\[([^\]]+)\]/g, (_, param) => fill(param));
			expect(countedPayload('event', { url })?.url, route).toBe(route.replace(/\[[^\]]+\]/g, '…'));
		}
	});
});
