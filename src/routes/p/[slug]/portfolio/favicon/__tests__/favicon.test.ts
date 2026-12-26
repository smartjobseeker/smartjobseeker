/**
 * `GET /p/<slug>/portfolio/favicon`: the published theme's icon and nothing
 * else. It is asked for with no token and no key, so a site that is not
 * published, an account that is closed and a theme with no icon all have to
 * be a 404.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockProfile = vi.fn();
const mockClosed = vi.fn();
const mockThemeById = vi.fn();
const mockAnonymous = vi.fn();

vi.mock('#lib/server/db/index.ts', () => ({
	db: { query: { profiles: { findFirst: () => mockProfile() } } }
}));
vi.mock('#lib/server/db/schema.ts', () => ({ profiles: { slug: 'slug', id: 'id' } }));
vi.mock('drizzle-orm', () => ({ eq: () => ({}), and: () => ({}), isNull: () => ({}) }));
vi.mock('#lib/server/profile/access-control.ts', () => ({
	publicPagesClosed: () => mockClosed()
}));
vi.mock('#lib/server/profile/anonymity.ts', () => ({
	isAnonymousVersion: (...args: unknown[]) => mockAnonymous(...args)
}));
vi.mock('#lib/server/profile/portfolio-themes.ts', () => ({
	getPortfolioThemeById: (...args: unknown[]) => mockThemeById(...args)
}));

import { GET } from '../+server';

const ICON = '0b0e5a3c-1f6d-4c57-9d0e-3a4b5c6d7e8f';
const PROFILE = {
	id: 1,
	user_id: 'u1',
	public_portfolio_theme_id: 9,
	public_portfolio_version_id: 5
};

async function get(): Promise<{ status: number; location?: string; cache?: string }> {
	const headers: Record<string, string> = {};
	try {
		await (GET as unknown as (e: unknown) => Promise<Response>)({
			params: { slug: 'alex' },
			setHeaders: (h: Record<string, string>) => Object.assign(headers, h)
		});
	} catch (thrown) {
		const t = thrown as { status: number; location?: string };
		return { status: t.status, location: t.location, cache: headers['Cache-Control'] };
	}
	throw new Error('the handler returned instead of redirecting or refusing');
}

describe('portfolio favicon', () => {
	beforeEach(() => {
		mockProfile.mockReset().mockResolvedValue(PROFILE);
		mockClosed.mockReset().mockResolvedValue(false);
		mockAnonymous.mockReset().mockResolvedValue(false);
		mockThemeById.mockReset().mockResolvedValue({ config: { assets: { favicon: ICON } } });
	});

	it('sends a visitor to the published theme’s icon', async () => {
		expect(await get()).toEqual({
			status: 302,
			location: `/assets/${ICON}`,
			cache: 'public, max-age=3600'
		});
		expect(mockThemeById).toHaveBeenCalledWith(1, 9);
	});

	it('is a 404 for a profile nobody has', async () => {
		mockProfile.mockResolvedValue(undefined);
		expect((await get()).status).toBe(404);
	});

	it('is a 404 while the account’s public pages are closed', async () => {
		mockClosed.mockResolvedValue(true);
		expect((await get()).status).toBe(404);
		expect(mockThemeById).not.toHaveBeenCalled();
	});

	it('is a 404 for a site that is not published', async () => {
		mockProfile.mockResolvedValue({ ...PROFILE, public_portfolio_version_id: null });
		expect((await get()).status).toBe(404);
		mockProfile.mockResolvedValue({ ...PROFILE, public_portfolio_theme_id: null });
		expect((await get()).status).toBe(404);
		expect(mockThemeById).not.toHaveBeenCalled();
	});

	it('is a 404 when the version it publishes is anonymous', async () => {
		mockAnonymous.mockResolvedValue(true);
		expect((await get()).status).toBe(404);
		expect(mockAnonymous).toHaveBeenCalledWith(1, 5);
	});

	it('is a 404 when the theme has no icon, or names something that is not a file', async () => {
		mockThemeById.mockResolvedValue({ config: { assets: {} } });
		expect((await get()).status).toBe(404);
		mockThemeById.mockResolvedValue({ config: { assets: { favicon: '../../admin' } } });
		expect((await get()).status).toBe(404);
		mockThemeById.mockResolvedValue(null);
		expect((await get()).status).toBe(404);
	});
});
