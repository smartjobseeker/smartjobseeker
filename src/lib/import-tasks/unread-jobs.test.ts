import { describe, expect, it } from 'vitest';
import { isUnreadable, mostlyFailed, mostlyUnreadable } from './unread-jobs';

describe('isUnreadable', () => {
	it('goes by the reason the item was skipped for', () => {
		expect(isUnreadable('Missing description')).toBe(true);
		expect(isUnreadable('Click did not change page content')).toBe(true);
		for (const reason of ['> 5 duplicates', 'Limit reached (25)', 'Cancelled by user', null]) {
			expect(isUnreadable(reason), String(reason)).toBe(false);
		}
	});
});

describe('mostlyUnreadable', () => {
	it('needs five of them and half of what was opened', () => {
		expect(mostlyUnreadable({ imported: 5, unreadable: 5, failed: 0 })).toBe(true);
		expect(mostlyUnreadable({ imported: 6, unreadable: 5, failed: 0 })).toBe(false);
		expect(mostlyUnreadable({ imported: 0, unreadable: 4, failed: 0 })).toBe(false);
	});

	it('is about the pages, not about errors of ours', () => {
		const tally = { imported: 3, unreadable: 0, failed: 15 };
		expect(mostlyUnreadable(tally)).toBe(false);
		expect(mostlyFailed(tally)).toBe(true);
	});
});
