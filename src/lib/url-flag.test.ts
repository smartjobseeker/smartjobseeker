import { describe, expect, it } from 'vitest';
import { withoutFlag } from './url-flag.ts';

describe('withoutFlag', () => {
	it('returns null when the flag is not in the address', () => {
		expect(withoutFlag(new URL('https://x.test/applications/5'), 'started')).toBeNull();
	});

	it('takes the flag out and keeps the rest of the address', () => {
		const url = new URL('https://x.test/applications/5?tab=texts&started#notes');
		const rest = withoutFlag(url, 'started');
		expect(rest?.href).toBe('https://x.test/applications/5?tab=texts#notes');
	});

	it('leaves the address it was given alone', () => {
		const url = new URL('https://x.test/applications/5?started');
		withoutFlag(url, 'started');
		expect(url.searchParams.has('started')).toBe(true);
	});
});
