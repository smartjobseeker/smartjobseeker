/**
 * Tests for touchProfile — bumps profiles.date_updated so the matcher's
 * collected_data staleness check re-exports the profile after a child-record
 * edit (skills, work experiences, interview stories, etc.).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mock the Drizzle update chain: db.update(profiles).set({...}).where(...)
const mockWhere = vi.fn().mockResolvedValue({});
const mockSet = vi.fn().mockReturnValue({ where: mockWhere });
const mockUpdate = vi.fn().mockReturnValue({ set: mockSet });

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		update: (...a: unknown[]) => mockUpdate(...a)
	}
}));

vi.mock('drizzle-orm', () => ({
	// Return the compared value so the where-arg is inspectable in assertions.
	eq: vi.fn((_col: unknown, val: unknown) => val)
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	profiles: { id: 'profiles.id' }
}));

import { touchProfile } from '../touch-profile';

describe('touchProfile', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockWhere.mockResolvedValue({});
	});

	it('updates the profiles table', async () => {
		await touchProfile(42);
		expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ id: 'profiles.id' }));
	});

	it('sets date_updated to a fresh Date', async () => {
		await touchProfile(42);
		expect(mockSet).toHaveBeenCalledWith(
			expect.objectContaining({ date_updated: expect.any(Date) })
		);
	});

	it('marks printed data changed by default', async () => {
		await touchProfile(42);
		const set = mockSet.mock.calls[0][0];
		expect(set.printed_updated).toBeInstanceOf(Date);
		expect(set.printed_updated).toBe(set.date_updated);
	});

	it('leaves printed_updated alone for a change that never prints', async () => {
		await touchProfile(42, { printed: false });
		const set = mockSet.mock.calls[0][0];
		expect(set.date_updated).toBeInstanceOf(Date);
		expect(set).not.toHaveProperty('printed_updated');
	});

	it('scopes the update to the given profile id', async () => {
		await touchProfile(7);
		// Our eq() mock returns its value arg, so where() receives the profile id.
		expect(mockWhere).toHaveBeenCalledWith(7);
	});
});
