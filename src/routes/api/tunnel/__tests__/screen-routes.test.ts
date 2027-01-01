/**
 * A shared device shows one person at a time the browser, on their own
 * profile. These routes say who is asking; the tunnel server decides.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	tunnel: vi.fn(),
	hasDeviceAccess: vi.fn(),
	findTask: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	db: {},
	dbDirect: { query: { search_tasks: { findFirst: mocks.findTask } } }
}));
vi.mock('#lib/server/device-shares.ts', () => ({ hasDeviceAccess: mocks.hasDeviceAccess }));
vi.mock('#lib/server/tunnel-control.ts', async (original) => ({
	...(await original<typeof import('#lib/server/tunnel-control.ts')>()),
	tunnelControlFetchAs: mocks.tunnel
}));

import { POST as openVnc } from '../vnc/[apiKeyId]/+server';
import { POST as sendInput } from '../input/[apiKeyId]/+server';
import { GET as picture } from '../screencast/[apiKeyId]/+server';
import { GET as follow } from '../screencast/[apiKeyId]/stream/+server';

const event = (body?: unknown) =>
	({
		params: { apiKeyId: '12' },
		locals: { user: { id: 'user-1' } },
		request: new Request('https://app.example', { method: 'POST', body: JSON.stringify(body) })
	}) as never;

beforeEach(() => {
	mocks.tunnel.mockReset().mockResolvedValue(Response.json({ token: 'abc' }));
	mocks.hasDeviceAccess.mockReset().mockResolvedValue(true);
	mocks.findTask.mockReset().mockResolvedValue({ profile_id: 5, profile: { user_id: 'user-1' } });
});

describe('POST /api/tunnel/vnc/[apiKeyId]', () => {
	it('opens the browser on the profile of the task it is opened from', async () => {
		const response = await openVnc(event({ taskId: 7 }));
		expect(await response.json()).toEqual({ token: 'abc', apiKeyId: 12 });
		expect(mocks.tunnel.mock.calls[0].slice(0, 2)).toEqual([
			{ userId: 'user-1', profileId: 5 },
			'/vnc-token/12'
		]);
	});

	it('says so when it is only to watch, which opens nothing', async () => {
		await openVnc(event({ taskId: 7, watch: true }));
		expect(mocks.tunnel.mock.calls[0][1]).toBe('/vnc-token/12?watch=1');
	});

	it("refuses somebody else's task, and a request without one", async () => {
		mocks.findTask.mockResolvedValue({ profile_id: 9, profile: { user_id: 'user-2' } });
		await expect(openVnc(event({ taskId: 7 }))).rejects.toMatchObject({ status: 404 });
		await expect(openVnc(event())).rejects.toMatchObject({ status: 400 });
		await expect(openVnc(event({ taskId: '7' }))).rejects.toMatchObject({ status: 400 });
		expect(mocks.tunnel).not.toHaveBeenCalled();
	});

	it('refuses a device that is not shared with them', async () => {
		mocks.hasDeviceAccess.mockResolvedValue(false);
		await expect(openVnc(event({ taskId: 7 }))).rejects.toMatchObject({ status: 403 });
		expect(mocks.tunnel).not.toHaveBeenCalled();
	});

	it('offers the owner of the device to end what is in their way', async () => {
		mocks.tunnel.mockResolvedValue(
			Response.json({ error: 'In use', takeOver: 'browser' }, { status: 409 })
		);
		const response = await openVnc(event({ taskId: 7 }));
		expect(response.status).toBe(409);
		expect(await response.json()).toEqual({ message: 'In use', takeOver: 'browser', apiKeyId: 12 });
	});

	it('passes on that somebody else is using the browser', async () => {
		mocks.tunnel.mockResolvedValue(Response.json({ error: 'In use' }, { status: 409 }));
		await expect(openVnc(event({ taskId: 7 }))).rejects.toMatchObject({
			status: 409,
			body: { message: 'In use' }
		});
	});
});

describe('a request whose body is held back until the share is over', () => {
	it.each([
		['opening the browser', openVnc, '{"taskId":7}'],
		['steering it', sendInput, '{"type":"rawKeyEvent"}']
	])('is refused: %s', async (_what, post, text) => {
		let shared = true;
		mocks.hasDeviceAccess.mockImplementation(async () => shared);
		let sendRest = () => {};
		const body = new ReadableStream({
			start(controller) {
				sendRest = () => {
					controller.enqueue(new TextEncoder().encode(text));
					controller.close();
				};
			}
		});
		const init = { method: 'POST', body, duplex: 'half' } as RequestInit;
		const answer = post({
			...(event() as object),
			request: new Request('https://app.example', init)
		} as never);
		await new Promise((done) => setTimeout(done, 10));
		shared = false;
		sendRest();
		await expect(answer).rejects.toMatchObject({ status: 403 });
		expect(mocks.tunnel).not.toHaveBeenCalled();
	});
});

describe('how many screens one person follows at once', () => {
	const opened = () =>
		follow({ ...(event() as object), url: new URL('https://app.example/stream') } as never);

	it('has an end, and closing one makes room', async () => {
		mocks.tunnel.mockResolvedValue(new Response(null, { status: 204 }));
		const streams = [];
		for (let i = 0; i < 8; i++) streams.push(await opened());
		await expect(opened()).rejects.toMatchObject({ status: 429 });
		await streams[0].body!.cancel();
		await vi.waitFor(async () => streams.push(await opened()));
		await Promise.all(streams.slice(1).map((stream) => stream.body!.cancel()));
	});

	it('goes for single pictures too', async () => {
		let answer = () => {};
		mocks.tunnel.mockImplementation(
			() => new Promise((done) => (answer = () => done(new Response(null, { status: 204 }))))
		);
		const answers: (() => void)[] = [];
		const waiting = [];
		for (let i = 0; i < 3; i++) {
			waiting.push(picture(event()));
			await vi.waitFor(() => expect(mocks.tunnel).toHaveBeenCalledTimes(i + 1));
			answers.push(answer);
		}
		await expect(picture(event())).rejects.toMatchObject({ status: 429 });
		answers.forEach((give) => give());
		await Promise.all(waiting);
		mocks.tunnel.mockResolvedValue(new Response(null, { status: 204 }));
		expect((await picture(event())).status).toBe(204);
	});
});

describe('watching and steering', () => {
	it('say who is asking', async () => {
		await sendInput(event({ type: 'rawKeyEvent' }));
		mocks.tunnel.mockResolvedValue(new Response(null, { status: 204 }));
		expect((await picture(event())).status).toBe(204);
		expect(mocks.tunnel.mock.calls.map(([viewer, path]) => [viewer, path])).toEqual([
			[{ userId: 'user-1' }, '/input/12'],
			[{ userId: 'user-1' }, '/screencast/12/frame']
		]);
	});
});
