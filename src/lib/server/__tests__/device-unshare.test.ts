/** Ending a share closes what the person has open on the device. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ endDeviceTurn: vi.fn(), removed: 1 }));

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: { api_keys: { findFirst: async () => ({ id: 12 }) } },
		delete: () => ({ where: async () => ({ rowCount: mocks.removed }) }),
		execute: async () => ({ rowCount: 0 })
	}
}));
vi.mock('#lib/server/contacts.ts', () => ({}));
vi.mock('#lib/server/notifications.ts', () => ({}));
vi.mock('#lib/server/credential-shares.ts', () => ({ revokeOrphanedCredentialShares: vi.fn() }));
vi.mock('#lib/server/tunnel-control.ts', () => ({ endDeviceTurn: mocks.endDeviceTurn }));

import { unshareDevice } from '../device-shares';

beforeEach(() => {
	mocks.endDeviceTurn.mockReset();
	mocks.removed = 1;
});

describe('unshareDevice', () => {
	it('cuts the person off the device', async () => {
		expect(await unshareDevice(12, 'owner', 'friend')).toBe(true);
		expect(mocks.endDeviceTurn).toHaveBeenCalledWith(12, 'friend');
	});

	it('touches nobody when there was no share', async () => {
		mocks.removed = 0;
		expect(await unshareDevice(12, 'owner', 'friend')).toBe(false);
		expect(mocks.endDeviceTurn).not.toHaveBeenCalled();
	});
});
