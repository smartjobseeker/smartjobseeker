/** The owner of a device ends somebody else's turn on it, their running import included. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	tunnel: vi.fn(),
	findKey: vi.fn(),
	hasDeviceAccess: vi.fn(),
	requestRunStop: vi.fn()
}));

vi.mock('node:timers/promises', () => ({ setTimeout: async () => {} }));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { query: { api_keys: { findFirst: mocks.findKey } } }
}));
vi.mock('#lib/server/device-shares.ts', () => ({ hasDeviceAccess: mocks.hasDeviceAccess }));
vi.mock('#lib/server/import-tasks/stop-run.ts', () => ({
	requestRunStop: mocks.requestRunStop,
	STOPPED_BY_DEVICE_OWNER: 'taken back'
}));
vi.mock('#lib/server/tunnel-control.ts', async (original) => ({
	...(await original<typeof import('#lib/server/tunnel-control.ts')>()),
	tunnelControlFetchAs: mocks.tunnel
}));

import { POST } from '../take-over/[apiKeyId]/+server';

const takeOver = (what: string, user: object = { id: 'owner' }, runId?: unknown) =>
	POST({
		params: { apiKeyId: '12' },
		locals: { user },
		request: new Request('https://app.example', {
			method: 'POST',
			body: JSON.stringify({ takeOver: what, runId })
		})
	} as never);

const answers = (...bodies: object[]) => {
	for (const body of bodies) mocks.tunnel.mockResolvedValueOnce(Response.json(body));
};
const asked = () => mocks.tunnel.mock.calls.map(([viewer, path]) => [viewer.userId, path]);

beforeEach(() => {
	mocks.tunnel.mockReset();
	mocks.findKey.mockReset().mockResolvedValue({ id: 12 });
	mocks.hasDeviceAccess.mockReset().mockResolvedValue(false);
	mocks.requestRunStop.mockReset().mockResolvedValue(true);
});

describe('POST /api/tunnel/take-over/[apiKeyId]', () => {
	it('closes a browser somebody opened', async () => {
		answers({ free: true, runId: null });
		expect((await takeOver('browser')).status).toBe(200);
		expect(asked()).toEqual([['owner', '/take-over/12']]);
		expect(mocks.requestRunStop).not.toHaveBeenCalled();
	});

	it('stops an import the ordinary way, once, and answers when it has', async () => {
		answers(
			{ free: false, runId: 70 },
			{ free: false, runId: 70 },
			{ free: false, runId: null },
			{ free: true, runId: null }
		);
		expect((await takeOver('import', { id: 'owner' }, 70)).status).toBe(200);
		expect(mocks.requestRunStop.mock.calls).toEqual([[70, 'taken back']]);
		expect(asked().map(([, path]) => path)).toEqual([
			'/take-over/12?import=70',
			'/take-over/12?import=70',
			'/take-over/12?import=70',
			'/take-over/12?import=70'
		]);
	});

	it('has to be told which import, so another one is not stopped in its place', async () => {
		for (const runId of [undefined, 'any', '70&x']) {
			await expect(takeOver('import', { id: 'owner' }, runId)).rejects.toMatchObject({
				status: 400
			});
		}
		expect(mocks.tunnel).not.toHaveBeenCalled();
	});

	it('is refused to someone the device is only shared with, and to a demo', async () => {
		mocks.findKey.mockResolvedValue(undefined);
		mocks.hasDeviceAccess.mockResolvedValue(true);
		await expect(takeOver('browser')).rejects.toMatchObject({ status: 403 });
		await expect(takeOver('browser', { id: 'demo', is_demo: true })).rejects.toMatchObject({
			status: 403
		});
		expect(mocks.tunnel).not.toHaveBeenCalled();
	});

	it('stops an import of their own on a shared device, as their own Stop would', async () => {
		mocks.findKey.mockResolvedValue(undefined);
		mocks.hasDeviceAccess.mockResolvedValue(true);
		answers({ free: false, runId: 70, own: true }, { free: true, runId: null });
		expect((await takeOver('import', { id: 'friend' }, 70)).status).toBe(200);
		expect(mocks.requestRunStop.mock.calls).toEqual([[70, undefined]]);
	});

	it('stops nothing for someone who may not use the device', async () => {
		mocks.findKey.mockResolvedValue(undefined);
		await expect(takeOver('import', { id: 'stranger' }, 70)).rejects.toMatchObject({
			status: 403
		});
		expect(mocks.tunnel).not.toHaveBeenCalled();
	});

	it('offers again when an import has started instead', async () => {
		mocks.tunnel.mockResolvedValue(
			Response.json({ error: 'An import runs', takeOver: 'import', runId: 71 }, { status: 409 })
		);
		const response = await takeOver('browser');
		expect(response.status).toBe(409);
		expect(await response.json()).toMatchObject({
			takeOver: 'import',
			runId: 71,
			apiKeyId: 12
		});
		expect(mocks.requestRunStop).not.toHaveBeenCalled();
	});
});
