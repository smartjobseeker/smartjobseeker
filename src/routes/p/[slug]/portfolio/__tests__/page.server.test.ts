/**
 * The portfolio's public page, as far as the private CV page changes it: the
 * page of a site with one carries none of the career, offers the way to it
 * only to a visitor who may open it, and lets the key a portfolio link left
 * open a site that is not published yet, as the link itself could.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockProfile = vi.fn();
const mockAccess = vi.fn();
const mockIncrement = vi.fn();
const mockTouch = vi.fn();
const mockReadKey = vi.fn();
const mockGiveKey = vi.fn();
const mockThemeById = vi.fn();
const mockThemes = vi.fn();

vi.mock('#lib/server/profile/default.ts', () => ({
	getProfileForPublicPage: () => mockProfile()
}));
vi.mock('#lib/server/profile/access-control.ts', () => ({
	checkProfileAccess: (...a: unknown[]) => mockAccess(...a),
	getVersionIdBySlug: async () => null
}));
vi.mock('#lib/server/auth/token-validation.ts', () => ({
	incrementTokenVisit: (...a: unknown[]) => mockIncrement(...a),
	touchTokenVisit: (...a: unknown[]) => mockTouch(...a)
}));
vi.mock('#lib/server/profile/portfolio-key.ts', () => ({
	readPortfolioKey: (...a: unknown[]) => mockReadKey(...a),
	givePortfolioKey: (...a: unknown[]) => mockGiveKey(...a)
}));
vi.mock('#lib/server/profile/portfolio-themes.ts', () => ({
	getPortfolioThemeById: () => mockThemeById(),
	getPortfolioTheme: async () => null,
	getPortfolioThemesForProfile: () => mockThemes()
}));
vi.mock('#lib/server/profile/translations.ts', () => ({
	loadTranslator: async () => ({ locale: null }),
	applyTranslations: () => {}
}));
vi.mock('#lib/server/profile/field-variants.ts', () => ({
	loadFieldVariants: async () => [],
	applyFieldVariants: () => {}
}));
vi.mock('#lib/server/profile/skill-words.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/profile/skill-words.ts')>()),
	loadDocumentSkillWords: async () => [],
	applySkillWords: () => {}
}));
vi.mock('#lib/server/profile/page-profile.ts', () => ({
	pageProfile: (profile: unknown) => profile
}));
const mockPlan = vi.hoisted(() => vi.fn(() => true));
vi.mock('#lib/server/posts/indexing.ts', () => ({ planAllowsIndexing: async () => mockPlan() }));
vi.mock('#lib/server/posts/public.ts', () => ({
	listPublishedPosts: async () => [],
	pickTeasers: () => [],
	postsByProject: () => ({})
}));
vi.mock('#lib/server/auth/turnstile.ts', () => ({
	turnstileConfigured: () => false,
	turnstileSiteKey: () => null
}));

import { load } from '../+page.server';

const SPLIT = { id: 9, name: 'S', slug: 's', config: { layout: 'showcase', privateCv: true } };
const ONE_PAGE = { id: 9, name: 'S', slug: 's', config: { layout: 'showcase' } };

function profile(over: Record<string, unknown> = {}) {
	return {
		id: 1,
		slug: 'alex',
		user_id: 'owner-1',
		email_address: null,
		phone_number: null,
		public_portfolio_theme_id: 9,
		public_portfolio_version_id: 5,
		profile_versions: [],
		highlights: [],
		references: [],
		side_projects: [],
		work_experiences: [
			{
				id: 10,
				name: 'NowCorp',
				work_experience_achievements: [{ id: 100, description: 'Cut costs 40%' }],
				work_experience_projects: [
					{ id: 11, name: 'Payments rewrite', featured: true },
					{ id: 12, name: 'Admin cleanup' }
				]
			}
		],
		...over
	};
}

const PUBLIC = { allowed: true, statusCode: 200, accessType: 'public', versionId: 5 };
const REFUSED = { allowed: false, statusCode: 404, message: 'Not found', accessType: 'public' };

const setHeaders = vi.fn();

async function run(path = '/p/alex/portfolio') {
	try {
		const data = await (load as unknown as (e: unknown) => Promise<Record<string, unknown>>)({
			params: { slug: 'alex' },
			url: new URL(`https://dev.example${path}`),
			locals: { user: null },
			cookies: {},
			setHeaders,
			getClientAddress: () => '127.0.0.1'
		});
		return { data, status: 200 };
	} catch (e) {
		return { data: null, status: (e as { status: number }).status };
	}
}

const json = (data: unknown) => JSON.stringify(data);

beforeEach(() => {
	vi.clearAllMocks();
	mockProfile.mockResolvedValue(profile());
	mockAccess.mockResolvedValue(PUBLIC);
	mockThemeById.mockResolvedValue(SPLIT);
	mockThemes.mockResolvedValue([SPLIT]);
	mockReadKey.mockResolvedValue(null);
});

describe('the public page of a site with a private CV page', () => {
	it('carries the featured project and none of the rest of the career', async () => {
		const { data } = await run();
		expect(data?.page).toBe('home');
		expect(json(data?.profile)).toContain('Payments rewrite');
		expect(json(data?.profile)).not.toContain('Admin cleanup');
		expect(json(data?.profile)).not.toContain('Cut costs 40%');
	});

	it('is for search engines when it is published, and not through a share link', async () => {
		const noindex = { 'X-Robots-Tag': 'noindex, nofollow' };
		await run();
		expect(setHeaders).not.toHaveBeenCalledWith(noindex);
		mockAccess.mockResolvedValue({ ...PUBLIC, accessType: 'token', tokenId: 3 });
		await run('/p/alex/portfolio?t=abc');
		expect(setHeaders).toHaveBeenCalledWith(noindex);
	});

	it('has links that search engines do not follow on the free plan', async () => {
		mockPlan.mockReturnValueOnce(false);
		await run();
		expect(setHeaders).toHaveBeenCalledWith({ 'X-Robots-Tag': 'nofollow' });
	});

	it('names no way to the CV page to a visitor without the key', async () => {
		const { data } = await run();
		expect(data?.cvHref).toBeNull();
		expect(data?.homeHref).toBeNull();
	});

	it('names it to one holding the key, and counts nothing for a published page', async () => {
		mockReadKey.mockResolvedValue({ token: 'abc', tokenId: 3, versionId: 77 });
		const { data } = await run('/p/alex/portfolio?lang=nl');
		expect(data?.cvHref).toBe('/p/alex/portfolio/cv?lang=nl');
		expect(data?.versionId).toBe(5);
		expect(mockTouch).not.toHaveBeenCalled();
		expect(mockIncrement).not.toHaveBeenCalled();
	});

	it('opens a site not yet published to the key, in the profile’s first theme', async () => {
		mockProfile.mockResolvedValue(profile({ public_portfolio_theme_id: null }));
		mockAccess.mockResolvedValue(REFUSED);
		mockThemeById.mockResolvedValue(null);
		mockReadKey.mockResolvedValue({ token: 'abc', tokenId: 3, versionId: 77 });
		const { data, status } = await run();
		expect(status).toBe(200);
		expect(data).toMatchObject({ versionId: 77, theme: SPLIT, accessType: 'token' });
		expect(mockTouch).toHaveBeenCalledWith(3);
	});

	it('stays closed to a visitor with neither', async () => {
		mockProfile.mockResolvedValue(profile({ public_portfolio_theme_id: null }));
		mockAccess.mockResolvedValue(REFUSED);
		expect((await run()).status).toBe(404);
	});

	it('does not let a key stand in for a token in the URL that was refused', async () => {
		mockAccess.mockResolvedValue({ ...REFUSED, accessType: 'token' });
		mockReadKey.mockResolvedValue({ token: 'abc', tokenId: 3, versionId: 77 });
		expect((await run('/p/alex/portfolio?t=revoked')).status).toBe(404);
	});

	it('takes a portfolio link in the URL as a key too, so its menu works', async () => {
		mockAccess.mockResolvedValue({
			allowed: true,
			statusCode: 200,
			accessType: 'token',
			versionId: 77,
			tokenId: 3,
			tokenFormat: 'portfolio',
			tokenExpiresAt: null
		});
		const { data } = await run('/p/alex/portfolio?t=abc');
		expect(mockIncrement).toHaveBeenCalledWith(3);
		expect(mockGiveKey).toHaveBeenCalledWith(expect.anything(), expect.any(URL), 1, 'abc', null);
		expect(data?.cvHref).toBe('/p/alex/portfolio/cv');
	});
});

describe('what the theme says about its owner', () => {
	const theme = {
		...SPLIT,
		config: {
			...SPLIT.config,
			businessFooter: true,
			siteUrl: 'https://alex-morgan.example',
			footerNote: 'Made by Alex Morgan'
		}
	};
	const business = {
		company_name: 'Alex Morgan Software',
		vat_id: 'NL001234567B01',
		profile_versions: [
			{ id: 5, toggles: [] },
			{ id: 77, toggles: ['anonymous'] }
		]
	};

	it('is left out for the link to an anonymous version', async () => {
		mockThemeById.mockResolvedValue(theme);
		mockProfile.mockResolvedValue(profile(business));
		const named = (await run()).data;
		expect(named?.business).toMatchObject({ name: 'Alex Morgan Software' });
		expect(named?.theme).toEqual(theme);
		expect(named?.seo).toMatchObject({ canonicalUrl: 'https://alex-morgan.example' });

		mockAccess.mockResolvedValue({ ...PUBLIC, accessType: 'token', versionId: 77 });
		const { data } = await run('/p/alex/portfolio?t=abc');
		expect(data).toMatchObject({ versionId: 77, business: null, page: 'home' });
		expect(json([data?.theme, data?.seo])).not.toMatch(/alex.morgan/i);
	});
});

describe('a site on one page', () => {
	it('carries the whole career and names no CV page, key or not', async () => {
		mockThemeById.mockResolvedValue(ONE_PAGE);
		mockReadKey.mockResolvedValue({ token: 'abc', tokenId: 3, versionId: 77 });
		const { data } = await run();
		expect(data?.page).toBe('site');
		expect(data?.cvHref).toBeNull();
		expect(json(data?.profile)).toContain('Admin cleanup');
	});
});
