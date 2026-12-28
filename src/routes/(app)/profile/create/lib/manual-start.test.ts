import { describe, expect, it } from 'vitest';
import { manualStart } from './manual-start';

describe('manualStart', () => {
	it("starts from the account's name and email", () => {
		expect(manualStart({ name: ' Sam Rivera ', email: 'sam@example.com' })).toEqual({
			basics: { name: 'Sam Rivera', email: 'sam@example.com' }
		});
	});

	it('starts empty when the account has neither', () => {
		expect(manualStart({ name: null, email: '' })).toEqual({
			basics: { name: '', email: undefined }
		});
		expect(manualStart(undefined)).toEqual({ basics: { name: '', email: undefined } });
	});
});
