import { describe, expect, it } from 'vitest';
import { ownerOnlyNote } from './device-format';

describe('ownerOnlyNote', () => {
	it('says nothing about a device that keeps people apart', () => {
		expect(ownerOnlyNote({ ownerOnly: false, desktop: false })).toBeNull();
		// A server from before it said so.
		expect(ownerOnlyNote({})).toBeNull();
	});

	it('promises an update only where one helps', () => {
		expect(ownerOnlyNote({ ownerOnly: true, desktop: false })).toContain('updated its image');
		expect(ownerOnlyNote({ ownerOnly: true, desktop: true })).not.toContain('image');
	});
});
