/** Our server opens an address for a user: who may ask, how often and with what. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), consumeKey: vi.fn() }));
vi.mock('#lib/server/net/site-preview.ts', () => ({ fetchSitePreview: mocks.fetch }));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	sitePreviewRateLimiter: { consumeKey: mocks.consumeKey }
}));

import { POST } from '../+server';

const ask = async (address: unknown, user: object | null = { id: 'alex' }) =>
	POST({
		locals: { user },
		request: new Request('https://app.example', {
			method: 'POST',
			body: JSON.stringify({ address })
		})
	} as never);

beforeEach(() => {
	mocks.fetch.mockReset().mockResolvedValue({ name: 'Acme', description: null });
	mocks.consumeKey.mockReset().mockResolvedValue(true);
});

describe('POST /api/site-preview', () => {
	it('answers with what the site says', async () => {
		const response = await ask('https://acme.example');
		expect(await response.json()).toEqual({ preview: { name: 'Acme', description: null } });
		expect(mocks.consumeKey).toHaveBeenCalledWith('alex');
	});

	it('opens nothing for a stranger, a demo, or an address that is none', async () => {
		await expect(ask('https://acme.example', null)).rejects.toMatchObject({ status: 401 });
		const demo = { id: 'demo', is_demo: true };
		await expect(ask('https://acme.example', demo)).rejects.toMatchObject({ status: 403 });
		for (const address of [undefined, 7, `https://acme.example/${'x'.repeat(2000)}`]) {
			await expect(ask(address)).rejects.toMatchObject({ status: 400 });
		}
		expect(mocks.fetch).not.toHaveBeenCalled();
	});

	it('opens nothing for who asks too often', async () => {
		mocks.consumeKey.mockResolvedValue(false);
		await expect(ask('https://acme.example')).rejects.toMatchObject({ status: 429 });
		expect(mocks.fetch).not.toHaveBeenCalled();
	});
});
