/** GET /api/site-logo/<host>: a signed-in user, a real host name, and Google's icon for it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getPlatformLogo = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/platform-logo.ts', () => ({ getPlatformLogo }));

import { GET } from '../+server';

const get = (host: string, user: { id: string } | null = { id: 'user-1' }) =>
	GET({ params: { host }, locals: { user, session: null } } as unknown as Parameters<
		typeof GET
	>[0]);

describe('GET /api/site-logo/[host]', () => {
	beforeEach(() => {
		getPlatformLogo.mockReset();
		getPlatformLogo.mockResolvedValue({ body: new Uint8Array([1]), contentType: 'image/png' });
	});

	it('serves the logo of a host', async () => {
		const res = await get('gitlab.com');
		expect(res.headers.get('Content-Type')).toBe('image/png');
		expect(getPlatformLogo).toHaveBeenCalledWith('gitlab.com');
	});

	it('rejects a visitor who is not signed in', async () => {
		await expect(get('gitlab.com', null)).rejects.toMatchObject({ status: 401 });
	});

	it.each(['localhost', '10.0.0.1', '[::1]', 'gitlab.com/alex', 'gitlab.com?x=1', 'a b.com'])(
		'asks nobody about %s',
		async (host) => {
			await expect(get(host)).rejects.toMatchObject({ status: 404 });
			expect(getPlatformLogo).not.toHaveBeenCalled();
		}
	);

	it('404s when the site has no logo', async () => {
		getPlatformLogo.mockResolvedValue(null);
		await expect(get('gitlab.com')).rejects.toMatchObject({ status: 404 });
	});
});
