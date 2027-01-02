/**
 * The Umami wrapper's event data.
 *
 * `track()` grew an optional data argument for the funnel events. The property
 * worth pinning is that an event without data is still sent with ONE argument:
 * Umami treats `track(name, undefined)` the same today, but every existing
 * event name was recorded through the one-argument call and there is no reason
 * to find out whether a future script version agrees.
 */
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

describe('forgetVisits', () => {
	it('puts an empty id in the place of the account', async () => {
		const umamiIdentify = vi.fn();
		vi.stubGlobal('window', { umami: { track: umamiTrack, identify: umamiIdentify } });
		const { forgetVisits } = await import('../analytics');

		forgetVisits();

		expect(umamiIdentify.mock.calls).toEqual([[{ id: '' }]]);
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
			referrer: 'https://app.example.com/invite/…',
			title: 'Sign up'
		});
		expect(countedPayload('event', { url: '/jobs?next=%2Fdemo%2FSECRET' })).toEqual({
			url: '/jobs'
		});
	});
});
