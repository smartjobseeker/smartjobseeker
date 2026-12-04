import { describe, expect, it } from 'vitest';
import { isReservedAddress } from '../reserved-address';

describe('isReservedAddress', () => {
	it.each([
		'alex.morgan@example.com',
		'alex@EXAMPLE.org',
		'alex@mail.example.net',
		'demo-1@demo.smartjobseeker.local',
		'someone@app.test',
		'someone@acme.example',
		'someone@nothing.invalid',
		'root@localhost',
		'alex@example.com.'
	])('holds %s back', (address) => {
		expect(isReservedAddress(address)).toBe(true);
	});

	it.each([
		'alex@acme.io',
		// The reserved names only count as the whole domain or its end.
		'alex@example.com.acme.io',
		'alex@notexample.com',
		'alex@myexample.org',
		'alex@contest.dev',
		'example.com',
		''
	])('lets %s through', (address) => {
		expect(isReservedAddress(address)).toBe(false);
	});
});
