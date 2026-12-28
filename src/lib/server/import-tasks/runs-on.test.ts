import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
	key: null as Record<string, unknown> | null,
	access: true,
	connected: null as Record<string, unknown> | null
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			api_keys: { findFirst: async () => state.key },
			users: { findFirst: async () => ({ name: null, email: 'alex.morgan@example.com' }) }
		}
	}
}));
vi.mock('#lib/server/device-shares.ts', () => ({ hasDeviceAccess: async () => state.access }));
vi.mock('#lib/server/sjs-browser-status.ts', () => ({
	getPreferredDevice: async () => state.connected
}));

import { runsOn, runsOnWords } from './runs-on.ts';

const words = async (id: number | null) => runsOnWords(await runsOn(id, 'user-1'));
const ANY = 'Whichever device is connected when it runs, your own first';

beforeEach(() => {
	state.key = { id: 9, name: 'Home NAS', user_id: 'user-1', revoked: false };
	state.access = true;
	state.connected = { apiKeyId: 4, apiKeyName: 'Laptop', isShared: false, ownerLabel: null };
});

it('is the device a task is set to, connected or not, with whose it is', async () => {
	expect(await words(9)).toBe('Home NAS');
	state.key!.user_id = 'user-2';
	expect(await words(9)).toBe('Home NAS, shared by alex.morgan@example.com');
});

it('is the connected one when the task is set to none it may use', async () => {
	expect(await words(null)).toBe(`${ANY}. Now that is Laptop`);
	state.key!.revoked = true;
	expect(await words(9)).toBe(`${ANY}. Now that is Laptop`);
	state.key!.revoked = false;
	state.access = false;
	state.connected = {
		apiKeyId: 5,
		apiKeyName: 'Studio',
		isShared: true,
		ownerLabel: 'Sam One'
	};
	expect(await words(9)).toBe(`${ANY}. Now that is Studio, shared by Sam One`);
	state.connected = null;
	expect(await words(null)).toBe(ANY);
});
