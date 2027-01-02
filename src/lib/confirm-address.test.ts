import { describe, expect, it } from 'vitest';
import { confirmedURL } from './confirm-address.ts';

describe('confirmedURL', () => {
	it('lands on the sign-in form, with the page the visitor wanted', () => {
		expect(confirmedURL()).toBe('/login');
		expect(confirmedURL(null)).toBe('/login');
		expect(confirmedURL('/jobs?sort=top&page=2')).toBe(
			'/login?redirect=%2Fjobs%3Fsort%3Dtop%26page%3D2'
		);
	});
});
