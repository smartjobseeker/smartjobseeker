import { expect, it } from 'vitest';
import { sameSite } from './same-site.ts';

it.each([
	['https://de.jobs.example.com/search?q=x', 'https://www.example.com/'],
	['https://www.example.nl', 'https://mijn.example.nl/']
])('%s is on %s', (one, other) => {
	expect(sameSite(one, other)).toBe(true);
});

it.each([
	['https://example.com.evil.test/', 'https://example.com'],
	['https://evil.test/?x=https://example.com', 'https://example.com'],
	['https://example.com@evil.test/', 'https://example.com'],
	['https://one.co.uk', 'https://other.co.uk'],
	['https://203.0.113.4', 'https://203.0.113.5'],
	['', '']
])('%s is not on %s', (one, other) => {
	expect(sameSite(one, other)).toBe(false);
});
