/** Who may say that a device is signed in to a task's site, and for which device. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const noteSignIn = vi.hoisted(() => vi.fn(async () => {}));
const doneWithBrowser = vi.hoisted(() => vi.fn(async () => {}));
const task = vi.hoisted(() => ({
	profile_id: 100,
	platform_id: 5 as number | null,
	profile: { user_id: 'user-1' }
}));

vi.mock('#lib/server/import-tasks/site-sign-ins.ts', () => ({ noteSignIn }));
vi.mock('#lib/server/tunnel-control.ts', () => ({ doneWithBrowser }));
vi.mock('#lib/server/sjs-browser-status.ts', () => ({
	// Device 3 is the user's and connected; no other is.
	resolveTunnelDevice: async (_user: string, id: string) => (id === '3' ? { apiKeyId: 3 } : null)
}));
vi.mock('#lib/server/db/index.ts', () => {
	const dbDirect = { query: { search_tasks: { findFirst: async () => task } } };
	return { db: dbDirect, dbDirect };
});

import { POST } from '../+server';

async function say(body: unknown, user: object | null = { id: 'user-1' }): Promise<number> {
	const event = {
		params: { id: '7' },
		locals: { user, session: null },
		request: new Request('http://localhost/', { method: 'POST', body: JSON.stringify(body) })
	};
	try {
		return (await (POST as unknown as (e: unknown) => Promise<Response>)(event)).status;
	} catch (err) {
		return (err as { status: number }).status;
	}
}

beforeEach(() => {
	noteSignIn.mockClear();
	doneWithBrowser.mockClear();
	task.platform_id = 5;
});

describe('POST signed-in', () => {
	it('writes it down for the task’s profile and site, on that device', async () => {
		expect(await say({ apiKeyId: 3 })).toBe(200);
		expect(noteSignIn).toHaveBeenCalledWith({ profileId: 100, platformId: 5, apiKeyId: 3 }, true);
		// Imports that wait for the browser go on.
		expect(doneWithBrowser).toHaveBeenCalledWith(3, 'user-1');
	});

	it.each([
		['somebody else', { apiKeyId: 3 }, { id: 'user-2' }, 403],
		['a demo', { apiKeyId: 3 }, { id: 'user-1', is_demo: true }, 403],
		['a device that is not theirs', { apiKeyId: 4 }, { id: 'user-1' }, 404],
		['a call that names no device', {}, { id: 'user-1' }, 400]
	])('refuses %s', async (_who, body, user, status) => {
		expect(await say(body, user)).toBe(status);
		expect(noteSignIn).not.toHaveBeenCalled();
		expect(doneWithBrowser).not.toHaveBeenCalled();
	});

	it('refuses a task without a site', async () => {
		task.platform_id = null;
		expect(await say({ apiKeyId: 3 })).toBe(400);
	});
});
