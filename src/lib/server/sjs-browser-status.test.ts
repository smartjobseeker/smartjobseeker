/** Which device a task that is set to none runs on. */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	/** Connected devices per owner, as the tunnel server lists them. */
	connected: {} as Record<string, { apiKeyId: number; apiKeyName: string; ownerOnly?: boolean }[]>,
	keys: [] as { id: number; user_id: string; date_created: Date }[],
	share: undefined as { id: number } | undefined
}));

vi.mock('#lib/server/tunnel-control.ts', () => ({
	tunnelControlFetch: async (path: string) =>
		Response.json({ devices: mocks.connected[path.split('/').pop()!] ?? [] })
}));
vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: {
			api_keys: {
				findMany: async () => mocks.keys.filter((k) => k.user_id === 'alex'),
				findFirst: async () => mocks.keys.find((k) => k.user_id === 'sam')
			},
			device_shares: {
				findFirst: async () => mocks.share,
				findMany: async () => (mocks.share ? [{ api_key_id: 3 }] : [])
			},
			users: { findFirst: async () => ({ name: 'Sam', email: 'sam@example.com' }) }
		}
	}
}));

import { getDeviceById, getPreferredDevice, resolveTunnelDevice } from './sjs-browser-status.ts';

beforeEach(() => {
	mocks.keys = [
		{ id: 2, user_id: 'alex', date_created: new Date('2026-02-01') },
		{ id: 1, user_id: 'alex', date_created: new Date('2026-01-01') },
		{ id: 3, user_id: 'sam', date_created: new Date('2025-01-01') }
	];
	mocks.share = { id: 1 };
	mocks.connected = { sam: [{ apiKeyId: 3, apiKeyName: 'NAS', ownerOnly: true }] };
});

it('is their own oldest one that is connected', async () => {
	mocks.connected.alex = [
		{ apiKeyId: 2, apiKeyName: 'Laptop' },
		{ apiKeyId: 1, apiKeyName: 'Server' }
	];
	expect(await getPreferredDevice('alex')).toMatchObject({ apiKeyId: 1, isShared: false });
});

it('is never one that is shared with them, also when no other is connected', async () => {
	expect(await getPreferredDevice('alex')).toBeNull();
	expect(await resolveTunnelDevice('alex', null)).toBeNull();
});

it('is a shared one when that is asked for by name, with what its owner allows', async () => {
	expect(await getDeviceById('alex', 3)).toMatchObject({
		apiKeyId: 3,
		isShared: true,
		ownerLabel: 'Sam',
		ownerOnly: true
	});
	mocks.share = undefined;
	expect(await getDeviceById('alex', 3)).toBeNull();
});
