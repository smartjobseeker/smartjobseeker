/**
 * Tests for loadCollectedData — the profile-snapshot dependency of
 * calculateMatch.
 *
 * The behaviour under test is what a *missing* row does. It used to throw, and
 * because the BullMQ matcher queue calls calculateMatch without the export step
 * runMatcherCycle performs, a profile that had never been exported lost one
 * queued job per attempt until something else happened to export it.
 *
 * exportProfile signals failure by returning `{ success: false }` rather than
 * raising, which is the reason the two failure branches exist separately: a
 * refused export and an export that claims success but leaves no row are
 * different faults, and neither should be reported as the other.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const findFirst = vi.fn();
const exportProfile = vi.fn();

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { query: { collected_data: { findFirst: () => findFirst() } } },
	queryRawDirect: vi.fn(),
	sql: vi.fn(),
	eq: vi.fn(),
	and: vi.fn(),
	desc: vi.fn()
}));
vi.mock('#lib/server/ai-chat/job-utils.ts', () => ({
	createJobMatchingAiChat: vi.fn()
}));
// The rest of the module stays real: profile-data.ts, which matcher.ts
// imports, reads EXPORTED_PROFILE_KEYS from it as it loads.
vi.mock('#lib/server/profile/export.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/profile/export.ts')>()),
	exportProfile: (id: number) => exportProfile(id)
}));

import { loadCollectedData } from '../matcher.js';

const ROW = { id: 7, profile_id: 1, schema: '{}', data: '{}' };

beforeEach(() => {
	findFirst.mockReset();
	exportProfile.mockReset();
	vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('loadCollectedData', () => {
	it('returns the existing row without exporting', async () => {
		findFirst.mockResolvedValueOnce(ROW);

		await expect(loadCollectedData(1)).resolves.toBe(ROW);
		expect(exportProfile).not.toHaveBeenCalled();
	});

	it('exports and returns the row it creates when none exists', async () => {
		findFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce(ROW);
		exportProfile.mockResolvedValueOnce({ success: true, message: 'ok' });

		await expect(loadCollectedData(1)).resolves.toBe(ROW);
		expect(exportProfile).toHaveBeenCalledWith(1);
	});

	it("reports the export's own reason when it refuses", async () => {
		findFirst.mockResolvedValueOnce(undefined);
		exportProfile.mockResolvedValueOnce({
			success: false,
			message: 'Profile 1 not found'
		});

		await expect(loadCollectedData(1)).rejects.toThrow('Profile 1 not found');
	});

	it('distinguishes an export that succeeds but writes nothing', async () => {
		findFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined);
		exportProfile.mockResolvedValueOnce({ success: true, message: 'ok' });

		await expect(loadCollectedData(1)).rejects.toThrow('even after a successful export');
	});
});
