/** Whether search engines may keep the page of one featured work. */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ access: 'public', theme: 9 as number | null }));
vi.mock('#lib/server/profile/portfolio-site.ts', () => ({
	resolvePortfolioSite: async () => ({
		profile: {
			id: 1,
			slug: 'alex',
			user_id: 'owner-1',
			public_portfolio_theme_id: mocks.theme,
			public_portfolio_version_id: 5,
			profile_versions: [],
			highlights: [],
			references: [],
			side_projects: [],
			work_experiences: [
				{
					id: 10,
					name: 'Example Ltd',
					work_experience_achievements: [],
					work_experience_projects: [{ id: 11, name: 'Payments rewrite', featured: true }]
				}
			]
		},
		owner: false,
		holdsKey: false,
		token: null,
		versionId: 5,
		theme: { id: 9, name: 'S', slug: 's', config: { layout: 'showcase' } },
		access: { accessType: mocks.access }
	})
}));
vi.mock('#lib/server/posts/indexing.ts', () => ({ planAllowsIndexing: async () => true }));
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

import { load } from '../+page.server';

async function open() {
	const setHeaders = vi.fn();
	const data = (await (load as unknown as (event: unknown) => Promise<{ indexable: boolean }>)({
		params: { slug: 'alex', work: 'role-11-payments-rewrite' },
		url: new URL('https://jobs.example/p/alex/portfolio/work/role-11-payments-rewrite'),
		locals: {},
		cookies: {},
		setHeaders
	}))!;
	return { indexable: data.indexable, robots: setHeaders.mock.calls[0]?.[0]['X-Robots-Tag'] };
}

beforeEach(() => void Object.assign(mocks, { access: 'public', theme: 9 }));

it('may when the site is published', async () => {
	expect(await open()).toEqual({ indexable: true, robots: undefined });
});

it.each([
	['through a share link', { access: 'token' }],
	['to its owner', { access: 'owner' }],
	['before it is published', { theme: null }]
])('may not when it opens %s', async (_how, change) => {
	Object.assign(mocks, change);
	expect(await open()).toEqual({
		indexable: false,
		robots: expect.stringContaining('noindex')
	});
});
