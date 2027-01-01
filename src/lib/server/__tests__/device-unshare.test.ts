/** Ending a share closes what the person has open on the device. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	endDeviceUse: vi.fn(),
	/** Clearing a device from a person's import tasks. */
	unpin: vi.fn(async () => ({ rowCount: 0 })),
	removed: 1,
	/** Each user's devices, in the order they are asked for. */
	owned: [] as { id: number }[][]
}));

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: {
			api_keys: {
				findFirst: async () => ({ id: 12 }),
				findMany: async () => mocks.owned.shift()
			}
		},
		delete: () => ({
			where: (ids: { apiKeyId: number }[]) =>
				Object.assign(Promise.resolve({ rowCount: mocks.removed }), {
					returning: async () => ids
				})
		}),
		execute: mocks.unpin
	}
}));
vi.mock('drizzle-orm', async (importOriginal) => ({
	...(await importOriginal<typeof import('drizzle-orm')>()),
	inArray: (_column: unknown, ids: number[]) => ids.map((apiKeyId) => ({ apiKeyId })),
	and: (first: unknown) => first
}));
vi.mock('#lib/server/contacts.ts', () => ({}));
vi.mock('#lib/server/notifications.ts', () => ({}));
vi.mock('#lib/server/device-use.ts', () => ({ endDeviceUse: mocks.endDeviceUse }));

import { revokeAllSharesBetweenContacts, unshareDevice } from '../device-shares';

beforeEach(() => {
	mocks.endDeviceUse.mockReset();
	mocks.unpin.mockClear();
	mocks.removed = 1;
});

describe('unshareDevice', () => {
	it('cuts the person off the device', async () => {
		expect(await unshareDevice(12, 'owner', 'friend')).toBe(true);
		expect(mocks.endDeviceUse).toHaveBeenCalledWith(12, 'friend');
	});

	it('touches nobody when there was no share', async () => {
		mocks.removed = 0;
		expect(await unshareDevice(12, 'owner', 'friend')).toBe(false);
		expect(mocks.endDeviceUse).not.toHaveBeenCalled();
	});
});

describe('revokeAllSharesBetweenContacts', () => {
	it('cuts each of the two off the other’s devices', async () => {
		mocks.owned = [[{ id: 11 }], [{ id: 22 }]];
		await revokeAllSharesBetweenContacts('alex', 'robin');
		expect(mocks.endDeviceUse.mock.calls).toEqual([
			[11, 'robin'],
			[22, 'alex']
		]);
		// And their imports off it: set to it still, they would run there again
		// when the two share it anew.
		expect(mocks.unpin).toHaveBeenCalledTimes(2);
	});
});
