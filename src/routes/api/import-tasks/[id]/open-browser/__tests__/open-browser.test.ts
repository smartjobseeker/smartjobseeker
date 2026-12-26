/**
 * Opening a page in the device's browser is control of that browser, and a
 * demo runs on a device it doesn't own.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ tunnel: vi.fn() }));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			search_tasks: {
				findFirst: async () => ({
					id: 7,
					profile_id: 5,
					profile: { user_id: 'user-1' },
					job_platform: { url: 'https://jobs.example.com', search_page_url: null }
				})
			}
		}
	}
}));
vi.mock('#lib/server/sjs-browser-status.ts', () => ({
	resolveTunnelDevice: async () => ({ apiKeyId: 12 })
}));
vi.mock('#lib/server/tunnel-control.ts', async (original) => ({
	...(await original<typeof import('#lib/server/tunnel-control.ts')>()),
	tunnelControlFetchAs: mocks.tunnel
}));

import { POST } from '../+server';

const open = (user: Record<string, unknown>, body: unknown = {}) =>
	POST({
		params: { id: '7' },
		locals: { user: { id: 'user-1', ...user } },
		request: new Request('https://app.example', { method: 'POST', body: JSON.stringify(body) })
	} as unknown as Parameters<typeof POST>[0]);

beforeEach(() => {
	mocks.tunnel.mockReset().mockResolvedValue(new Response('{}'));
});

describe('POST /api/import-tasks/[id]/open-browser', () => {
	it('refuses a demo account, with or without a url of its own', async () => {
		await expect(open({ is_demo: true })).rejects.toMatchObject({ status: 403 });
		await expect(
			open({ is_demo: true }, { url: 'https://mail.example.com' })
		).rejects.toMatchObject({ status: 403 });
		expect(mocks.tunnel).not.toHaveBeenCalled();
	});

	it("opens the platform on the owner's device", async () => {
		const response = await open({ is_demo: false });
		expect(await response.json()).toMatchObject({ ok: true, url: 'https://jobs.example.com' });
		// On the profile of this task: the device keeps one Chrome profile each.
		expect(mocks.tunnel.mock.calls[0].slice(0, 2)).toEqual([
			{ userId: 'user-1', profileId: 5 },
			'/open-page/12'
		]);
	});

	it('says so when somebody else is using the browser', async () => {
		mocks.tunnel.mockResolvedValue(
			Response.json({ error: 'Someone else is using this browser' }, { status: 409 })
		);
		await expect(open({ is_demo: false })).rejects.toMatchObject({
			status: 409,
			body: { message: 'Someone else is using this browser' }
		});
	});
});
