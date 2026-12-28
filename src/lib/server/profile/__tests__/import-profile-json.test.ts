/**
 * Unit tests for profile import utility functions
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mock the database with Drizzle-style API
vi.mock('#lib/server/db/index.ts', () => ({
	inDirectTransaction: (work: () => unknown) => work(),
	dbDirect: {
		delete: vi.fn(),
		query: {
			profiles: {
				findFirst: vi.fn(),
				findMany: vi.fn()
			}
		}
	}
}));

vi.mock('drizzle-orm', () => ({
	eq: vi.fn((_col: unknown, val: unknown) => val),
	and: vi.fn((...args: unknown[]) => args),
	ne: vi.fn((_col: unknown, val: unknown) => val)
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	profiles: {
		user_id: 'profiles.user_id',
		id: 'profiles.id',
		name: 'profiles.name'
	}
}));

// Only the naming helper is under test here; the certificate files an overwrite
// keeps have tests of their own, and their module reaches the file reaper.
vi.mock('#lib/server/profile/certificate-file.ts', () => ({
	certificateFilesByName: () => Promise.resolve(new Map()),
	restoreCertificateFiles: () => Promise.resolve()
}));

// The same goes for what an overwrite leaves in place.
vi.mock('#lib/server/export/import-data/kept-work.ts', () => ({}));
const hold = vi.hoisted(() => vi.fn());
vi.mock('../anonymity', () => ({ holdVersions: hold }));
vi.mock('../stored-version-pdfs', () => ({ removeNamedPdfs: vi.fn() }));
// Has its own test, and prints through the whole PDF code.
vi.mock('../imported-versions', () => ({
	requireImportableVersions: vi.fn(),
	printImportedVersions: vi.fn()
}));

import { getUniqueProfileName, importProfileFromJson } from '../import-profile-json';
import { dbDirect } from '#lib/server/db/index.ts';
import { findFirst, findMany } from '../../__tests__/db-mocks';

describe('importProfileFromJson', () => {
	// Held after a delete, a PDF being stored and the import wait on each other.
	it('holds the versions of a profile it replaces before it deletes anything', async () => {
		findFirst(dbDirect.query.profiles).mockResolvedValueOnce({ id: 1, name: 'Alex Morgan' });
		hold.mockRejectedValueOnce(new Error('held'));
		await expect(
			importProfileFromJson({ profile: {} } as never, 'user-123', { overwriteProfileId: 1 })
		).rejects.toThrow('held');
		expect(hold).toHaveBeenCalledWith(1, 'update');
		expect(dbDirect.delete).not.toHaveBeenCalled();
	});
});

describe('getUniqueProfileName', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('should return the base name when no duplicates exist', async () => {
		findMany(dbDirect.query.profiles).mockResolvedValueOnce([
			{ name: 'Other Profile' },
			{ name: 'Another Profile' }
		]);

		const result = await getUniqueProfileName('My Profile', 'user-123');

		expect(result).toBe('My Profile');
		expect(findMany(dbDirect.query.profiles)).toHaveBeenCalled();
	});

	it("should append '2' when base name already exists", async () => {
		findMany(dbDirect.query.profiles).mockResolvedValueOnce([
			{ name: 'My Profile' },
			{ name: 'Other Profile' }
		]);

		const result = await getUniqueProfileName('My Profile', 'user-123');

		expect(result).toBe('My Profile 2');
	});

	it('should increment suffix until unique name is found', async () => {
		findMany(dbDirect.query.profiles).mockResolvedValueOnce([
			{ name: 'My Profile' },
			{ name: 'My Profile 2' },
			{ name: 'My Profile 3' }
		]);

		const result = await getUniqueProfileName('My Profile', 'user-123');

		expect(result).toBe('My Profile 4');
	});

	it('should handle gaps in numbering sequence', async () => {
		findMany(dbDirect.query.profiles).mockResolvedValueOnce([
			{ name: 'My Profile' },
			{ name: 'My Profile 3' },
			{ name: 'My Profile 5' }
		]);

		const result = await getUniqueProfileName('My Profile', 'user-123');

		expect(result).toBe('My Profile 2');
	});

	it('should handle empty profile list', async () => {
		findMany(dbDirect.query.profiles).mockResolvedValueOnce([]);

		const result = await getUniqueProfileName('My Profile', 'user-123');

		expect(result).toBe('My Profile');
	});

	it('should handle names with special characters', async () => {
		findMany(dbDirect.query.profiles).mockResolvedValueOnce([{ name: "John's Profile (2024)" }]);

		const result = await getUniqueProfileName("John's Profile (2024)", 'user-123');

		expect(result).toBe("John's Profile (2024) 2");
	});
});
