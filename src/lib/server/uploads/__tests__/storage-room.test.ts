/**
 * `requireProfileStorageRoom`: the storage check for a store that knows the
 * profile but not the account.
 *
 * Pinned: it asks the budget of the profile's owner, a replacement asks only
 * for what it adds, and a profile with no owner is not checked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuota = vi.fn();
vi.mock('#lib/server/billing/require-storage-quota.ts', () => ({
	requireStorageQuota: (...a: unknown[]) => mockQuota(...a)
}));

// Each select answers with the next queued result, in call order: the owner
// lookup first, then the replaced file's size.
const results: unknown[][] = [];
vi.mock('#lib/server/db/index.ts', () => {
	const chain = {
		from: () => chain,
		where: () => chain,
		limit: () => Promise.resolve(results.shift() ?? [])
	};
	return { dbDirect: { select: () => chain } };
});

import { requireProfileStorageRoom } from '../storage-room.ts';

beforeEach(() => {
	vi.clearAllMocks();
	results.length = 0;
});

describe('requireProfileStorageRoom', () => {
	it("asks the budget of the profile's owner for the whole file", async () => {
		results.push([{ userId: 'user-1' }]);

		await requireProfileStorageRoom(7, 5000);

		expect(mockQuota).toHaveBeenCalledWith('user-1', 5000);
	});

	it('asks a replacement only for what it adds', async () => {
		results.push([{ userId: 'user-1' }], [{ size: 3000 }]);

		await requireProfileStorageRoom(7, 5000, 'old-file');

		expect(mockQuota).toHaveBeenCalledWith('user-1', 2000);
	});

	it('asks nothing of a replacement that is smaller', async () => {
		results.push([{ userId: 'user-1' }], [{ size: 9000 }]);

		await requireProfileStorageRoom(7, 5000, 'old-file');

		expect(mockQuota).toHaveBeenCalledWith('user-1', 0);
	});

	it('passes on the refusal', async () => {
		results.push([{ userId: 'user-1' }]);
		mockQuota.mockRejectedValueOnce({ status: 403 });

		await expect(requireProfileStorageRoom(7, 5000)).rejects.toMatchObject({ status: 403 });
	});

	it('does not check a profile with no owner', async () => {
		results.push([{ userId: null }]);

		await requireProfileStorageRoom(7, 5000);

		expect(mockQuota).not.toHaveBeenCalled();
	});
});
