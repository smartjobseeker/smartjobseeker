/**
 * What an anonymous document leaves out.
 *
 * Modelled on the first one made here, which named its applicant eight ways:
 * the heading, the PDF's title field, the file name, the contact block (one
 * line of it a consultancy's address with their first name in it), an employer
 * called after them, two testimonials, and their home town twice. Each rule
 * below is one of those.
 */

import { describe, expect, it, vi } from 'vitest';

const dbMock = vi.hoisted(() => ({
	query: {} as Record<string, { findFirst?: unknown; findMany?: unknown }>
}));
vi.mock('#lib/server/db/index.ts', () => ({
	db: {},
	dbDirect: dbMock
}));

const {
	anonymiseProfileData,
	anonymiseTree,
	anonymousTemplate,
	anonymousTheme,
	identityOf,
	isAnonymousChain,
	isAnonymousVersion,
	isOwnBusiness,
	leadsToApplicant,
	keepsMoreBack,
	versionAnonymity,
	writingAnonymity
} = await import('../anonymity');
const { pageIsAnonymous, pageProfile } = await import('../page-profile');
const { ANONYMOUS_TOGGLE, isAnonymous, withAnonymous } = await import('#lib/resume-anonymity.ts');

function profile() {
	return {
		id: 1,
		slug: 'alex-morgan',
		name: 'Alex Morgan',
		title: 'Senior Engineer',
		company_name: 'Morgan Digital',
		email_address: 'alex@morgan.dev',
		phone_number: '+31 6 12345678',
		location: 'Utrecht, The Netherlands',
		location_timezone: 'CET',
		personal_website: 'https://www.alexmorgan.dev/',
		linkedin_profile: 'https://www.linkedin.com/in/alex-morgan-eng',
		github_profile: 'https://github.com/amorgan77',
		other_profiles: [
			{ name: 'Stack Overflow', url: 'https://stackoverflow.com/users/123456/amorgan77' }
		],
		nationality: 'Dutch',
		profile_photo_id: '7e1c2a9b-4d3f-4a8e-9b6c-1f2e3d4c5b6a',
		summary: 'Engineer with ten years of experience.',
		references: [{ author: 'Sam Lee', author_position: 'CTO', text: 'Alex rebuilt our platform.' }],
		highlights: [{ text: 'Alex shipped it' }],
		work_experiences: [
			{
				id: 1,
				name: 'Alex Morgan Software',
				location: 'Utrecht, NL',
				website: 'https://alexmorgan.dev',
				work_experience_projects: [{ id: 9, url: 'https://github.com/amorgan77/tool' }]
			},
			{ id: 2, name: 'Acme', location: 'Amsterdam, NL', website: 'https://acme.example' },
			{ id: 3, name: 'Morgan Digital', location: 'Utrecht, NL', website: null }
		],
		side_projects: [
			{ id: 5, name: 'Tool', url: 'https://github.com/amorgan77/tool', repo_url: null },
			{ id: 6, name: 'Site', url: 'https://example.org/', repo_url: null }
		],
		certificates: [{ id: 7, name: 'English', url: 'https://cert.example/x', credential_id: 'X1' }],
		profile_versions: [
			{
				id: 10,
				slug: 'base',
				name: 'Base',
				toggles: null,
				extension_links: [],
				overrides: []
			},
			{
				id: 11,
				slug: 'app-92',
				name: 'Engineer — Some Employer',
				toggles: [ANONYMOUS_TOGGLE],
				extension_links: [{ id: 1, extender_id: 11, extended_id: 10 }],
				overrides: []
			},
			{
				id: 12,
				slug: 'app-93',
				name: 'Built on app-92',
				toggles: ['hide:phone'],
				extension_links: [{ id: 2, extender_id: 12, extended_id: 11 }],
				overrides: []
			}
		]
	};
}

describe('the anonymous toggle', () => {
	it('is set and cleared without touching the other toggles', () => {
		expect(withAnonymous(['hide:phone', 'nationality'], true)).toEqual([
			'hide:phone',
			'nationality',
			ANONYMOUS_TOGGLE
		]);
		expect(withAnonymous(['hide:phone', ANONYMOUS_TOGGLE], false)).toEqual(['hide:phone']);
		expect(withAnonymous(null, true)).toEqual([ANONYMOUS_TOGGLE]);
		expect(withAnonymous([ANONYMOUS_TOGGLE], true)).toEqual([ANONYMOUS_TOGGLE]);
	});

	it('reaches the versions built on an anonymous one, and not the one it builds on', () => {
		const { profile_versions: versions } = profile();
		expect(isAnonymousChain(versions, 11)).toBe(true);
		expect(isAnonymousChain(versions, 12)).toBe(true);
		expect(isAnonymousChain(versions, 10)).toBe(false);
		expect(isAnonymousChain(versions, null)).toBe(false);
		expect(isAnonymous(versions[1].toggles)).toBe(true);
	});
});

describe('identityOf', () => {
	it('collects the handles and host a link to the applicant would carry', () => {
		const identity = identityOf(profile());
		expect(identity.name).toBe('Alex Morgan');
		expect(identity.companyName).toBe('Morgan Digital');
		expect(identity.linkMarks.sort()).toEqual([
			'alex-morgan-eng',
			'alexmorgan.dev',
			'amorgan77',
			'stackoverflow.com/users/123456/amorgan77'
		]);
	});
});

describe('isOwnBusiness', () => {
	const identity = identityOf(profile());

	it('is the company on the profile, or a name that contains the full name', () => {
		expect(isOwnBusiness('Morgan Digital', identity)).toBe(true);
		expect(isOwnBusiness('Alex Morgan Software', identity)).toBe(true);
		expect(isOwnBusiness('alex  morgan', identity)).toBe(true);
	});

	it('is not a company that only shares a first or last name', () => {
		expect(isOwnBusiness('Morgan Stanley', identity)).toBe(false);
		expect(isOwnBusiness('Alexander Morganson BV', identity)).toBe(false);
		expect(isOwnBusiness('Acme', identity)).toBe(false);
		expect(isOwnBusiness(null, identity)).toBe(false);
	});
});

describe('leadsToApplicant', () => {
	const identity = identityOf(profile());

	it('is a link under their handle or on their own site', () => {
		expect(leadsToApplicant('https://github.com/amorgan77/tool', identity)).toBe(true);
		expect(leadsToApplicant('https://alexmorgan.dev/blog', identity)).toBe(true);
		expect(leadsToApplicant('https://example.org/', identity)).toBe(false);
	});
});

describe('identityOf — profiles on any site', () => {
	const marks = (url: string) =>
		identityOf({ other_profiles: [{ name: 'Site', url }] }).linkMarks.sort();

	it('takes the handle and the whole address', () => {
		expect(marks('https://www.gitlab.com/Amorgan-Dev/')).toEqual([
			'amorgan-dev',
			'gitlab.com/amorgan-dev'
		]);
		expect(marks('https://social.example/@amorgan/about')).toEqual([
			'amorgan',
			'social.example/@amorgan/about'
		]);
	});

	it('does not take a page name for a handle, which would match unrelated links', () => {
		expect(marks('https://scholar.example.com/citations?user=aBc123')).toEqual([
			'scholar.example.com/citations?user=abc123'
		]);
		expect(marks('https://design.example/amorgan/projects')).toContain('amorgan');
		expect(marks('https://design.example/amorgan/projects')).not.toContain('projects');
	});

	it('takes the handle when the address goes on behind it', () => {
		for (const url of [
			'https://data.example/amorgan/code',
			'https://films.example/amorgan/reviews/latest',
			'https://shop.example/makers/amorgan'
		]) {
			const identity = identityOf({ other_profiles: [{ name: 'Site', url }] });
			expect(leadsToApplicant('https://data.example/amorgan/some-notebook', identity), url).toBe(
				true
			);
		}
	});

	it('knows a handle with accents, typed or encoded', () => {
		const identity = identityOf({
			other_profiles: [{ name: 'Site', url: 'https://social.example/@zoë-morgan' }],
			linkedin_profile: 'https://www.linkedin.com/in/rené-morgan'
		});
		for (const link of [
			'https://social.example/@zoë-morgan/1',
			'social.example/zoë-morgan',
			'https://social.example/@zo%C3%AB-morgan/1',
			'https://www.linkedin.com/in/rené-morgan/details',
			'https://www.linkedin.com/in/ren%C3%A9-morgan'
		]) {
			expect(leadsToApplicant(link, identity), link).toBe(true);
		}
		expect(leadsToApplicant('https://social.example/@someone', identity)).toBe(false);
	});

	it('uses the host of a profile that has a domain to itself', () => {
		expect(marks('https://alexmorgan.blog.example/')).toEqual(['alexmorgan.blog.example']);
	});
});

describe('anonymiseTree', () => {
	function anonymised(locale: string | null = 'nl') {
		const source = profile();
		const page: Record<string, unknown> = { ...source };
		anonymiseTree(page, identityOf(source), locale);
		return { page, source };
	}

	it('leaves out who the applicant is and where they live', () => {
		const { page } = anonymised();
		for (const field of [
			'name',
			'email_address',
			'phone_number',
			'location',
			'location_timezone',
			'personal_website',
			'linkedin_profile',
			'github_profile',
			'other_profiles',
			'nationality',
			'profile_photo_id'
		]) {
			expect(page[field], field).toBeNull();
		}
		expect(page.references).toEqual([]);
		expect(page.highlights).toEqual([]);
		// What the document is about stays.
		expect(page.title).toBe('Senior Engineer');
		expect(page.summary).toBe('Engineer with ten years of experience.');
	});

	it("prints the applicant's own business without its name, place, site or links", () => {
		const { page } = anonymised();
		const [own, other, company] = page.work_experiences as Array<Record<string, unknown>>;
		expect(own).toMatchObject({
			name: 'Eigen onderneming',
			location: null,
			website: null,
			work_experience_projects: [{ id: 9, url: null }]
		});
		expect(company).toMatchObject({ name: 'Eigen onderneming', location: null });
		expect(other).toMatchObject({
			name: 'Acme',
			location: 'Amsterdam, NL',
			website: 'https://acme.example'
		});
	});

	it('names the business in the language of the document', () => {
		const { page } = anonymised(null);
		expect((page.work_experiences as Array<{ name: string }>)[0].name).toBe('Own business');
	});

	it('drops the links that lead to the applicant and keeps the rest', () => {
		const { page } = anonymised();
		expect(page.side_projects).toMatchObject([
			{ name: 'Tool', url: null },
			{ name: 'Site', url: 'https://example.org/' }
		]);
		expect(page.certificates).toMatchObject([{ name: 'English', url: null, credential_id: null }]);
	});

	it('leaves the tree it was given alone', () => {
		const { source } = anonymised();
		expect(source.name).toBe('Alex Morgan');
		expect(source.work_experiences[0].name).toBe('Alex Morgan Software');
		expect(source.side_projects[0].url).toBe('https://github.com/amorgan77/tool');
	});
});

describe('pageProfile on an anonymous version', () => {
	it('carries nothing that names the applicant', () => {
		const page = pageProfile(profile(), 12, 'en');
		expect(pageIsAnonymous(page)).toBe(true);
		const source = JSON.stringify(page).toLowerCase();
		for (const mark of ['alex', 'morgan', 'utrecht', 'sam lee', '+31', 'dutch']) {
			expect(source, mark).not.toContain(mark);
		}
	});

	it('leaves a document that is not anonymous as it was', () => {
		const page = pageProfile(profile(), 10, 'en');
		expect(pageIsAnonymous(page)).toBe(false);
		expect(page.name).toBe('Alex Morgan');
		expect((page.work_experiences as Array<{ name: string }>)[0].name).toBe('Alex Morgan Software');
	});
});

describe('anonymousTemplate', () => {
	it("drops the brand's contact points and keeps its dress", () => {
		const template = {
			id: 1,
			name: 'Brand',
			slug: 'brand',
			config: { accent: '#ff0', contact: { email: 'alex@brand.example' } }
		};
		expect(anonymousTemplate(template).config).toEqual({ accent: '#ff0', contact: {} });
		expect(template.config.contact).toEqual({ email: 'alex@brand.example' });
		expect(anonymousTemplate(null)).toBeNull();
	});
});

describe('anonymousTheme', () => {
	const look = {
		layout: 'showcase' as const,
		palette: { light: { bright: '#123456' } },
		privateCv: true,
		plainQuotes: false
	};

	it('keeps the look and leaves out the pictures, the address and the texts', () => {
		const theme = {
			id: 1,
			name: "Alex's site",
			slug: 'alexs-site',
			config: {
				...look,
				assets: { photo: 'a', logo: 'b', favicon: 'c', ogImage: 'd', hero: 'e' },
				thumbnail: 'f',
				siteUrl: 'https://alexmorgan.example',
				titles: { about: 'About Alex' },
				contactIntro: 'Write to Alex',
				footerNote: 'By [Alex]',
				footerNoteUrl: 'https://alexmorgan.example'
			}
		};
		expect(anonymousTheme(theme)).toEqual({ id: 1, name: '', slug: '', config: look });
		expect(theme.config.assets.photo).toBe('a');
	});

	it('leaves out a setting this build does not know', () => {
		const config = { ...look, tagline: 'Hi, I am Alex' };
		expect(anonymousTheme({ id: 1, name: '', slug: '', config }).config).toEqual(look);
	});
});

describe('isAnonymousVersion', () => {
	it('finds the version by its slug or its id', async () => {
		dbMock.query.profile_versions = {
			findMany: async () => [
				{ id: 5, slug: 'named', toggles: [], extension_links: [] },
				{ id: 6, slug: 'blind', toggles: [ANONYMOUS_TOGGLE], extension_links: [] }
			]
		};
		expect(await isAnonymousVersion(1, 'blind')).toBe(true);
		expect(await isAnonymousVersion(1, 6)).toBe(true);
		expect(await isAnonymousVersion(1, 'named')).toBe(false);
		expect(await isAnonymousVersion(1, 5)).toBe(false);
	});
});

describe('versionAnonymity', () => {
	it('counts a version built on an anonymous one', async () => {
		dbMock.query.profile_versions = {
			findMany: async () => [
				{ id: 5, slug: 'named', toggles: [], extension_links: [] },
				{ id: 6, slug: 'blind', toggles: [ANONYMOUS_TOGGLE], extension_links: [] },
				{ id: 7, slug: 'built-on', toggles: [], extension_links: [{ extended_id: 6 }] }
			]
		};
		expect([...(await versionAnonymity(1))]).toEqual([
			[5, { slug: 'named', anonymous: false, hidden: ['nationality'] }],
			[6, { slug: 'blind', anonymous: true, hidden: ['nationality'] }],
			[7, { slug: 'built-on', anonymous: true, hidden: ['nationality'] }]
		]);
	});

	it('names what a version keeps back, through one it builds on too', async () => {
		dbMock.query.profile_versions = {
			findMany: async () => [
				{ id: 5, slug: 'base', toggles: ['hide:phone', 'nationality'], extension_links: [] },
				{ id: 7, slug: 'on', toggles: ['hide:email'], extension_links: [{ extended_id: 5 }] }
			]
		};
		const versions = await versionAnonymity(1);
		expect(versions.get(5)?.hidden).toEqual(['hide:phone']);
		expect(versions.get(7)?.hidden.sort()).toEqual(['hide:email', 'hide:phone']);
	});

	it('knows when a stored document shows more than the version does now', () => {
		const version = (hidden: string[], anonymous = false) => ({ slug: 'cv', anonymous, hidden });
		expect(keepsMoreBack(version([]), version(['hide:phone']))).toBe(true);
		expect(keepsMoreBack(version(['hide:phone']), version([]))).toBe(false);
		expect(keepsMoreBack(version(['hide:phone']), version(['hide:phone']))).toBe(false);
		expect(keepsMoreBack(version([]), version([], true))).toBe(true);
		expect(keepsMoreBack(version([], true), version([]))).toBe(false);
	});
});

describe('anonymiseProfileData', () => {
	it('gives the writer the work without who did it', () => {
		// The collected_data blob's own keys (exportProfile), not the page tree's.
		const source = profile();
		const blob = {
			name: source.name,
			title: source.title,
			summary: source.summary,
			email_address: source.email_address,
			phone_number: source.phone_number,
			location: source.location,
			location_timezone: source.location_timezone,
			nationality: source.nationality,
			personal_website: source.personal_website,
			linkedin_profile: source.linkedin_profile,
			github_profile: source.github_profile,
			other_profiles: source.other_profiles,
			references: source.references,
			highlights: [{ text: 'Shipped the checkout rewrite' }],
			work_experiences: source.work_experiences,
			side_projects: source.side_projects,
			certificates: source.certificates
		};
		const wish = { looking_for_text: 'I live in Utrecht and want a team nearby.' };
		const data = anonymiseProfileData({ ...blob, ...wish }, identityOf(source));
		for (const key of [
			'name',
			'email_address',
			'phone_number',
			'location',
			'nationality',
			'other_profiles',
			'looking_for_text'
		]) {
			expect(data, key).not.toHaveProperty(key);
		}
		expect(data).not.toHaveProperty('references');
		expect(data.summary).toBe('Engineer with ten years of experience.');
		expect((data.work_experiences as Array<{ name: string }>).map((w) => w.name)).toEqual([
			'Own business',
			'Acme',
			'Own business'
		]);
		const text = JSON.stringify(data).toLowerCase();
		for (const mark of ['alex', 'morgan', 'amorgan77', 'utrecht', 'sam lee']) {
			expect(text, mark).not.toContain(mark);
		}
	});
});

describe('writingAnonymity', () => {
	const application = { type: 'application', id: 92 };
	function answer(anonymous: boolean) {
		dbMock.query.applications = { findFirst: vi.fn(async () => ({ anonymous })) };
		dbMock.query.profiles = { findFirst: vi.fn(async () => profile()) };
	}

	it('strips the profile for a letter or an answer to an anonymous application', async () => {
		answer(true);
		for (const key of ['write_cover_letter', 'answer_application_question']) {
			const result = await writingAnonymity(1, key, application);
			expect(result?.strip, key).toBe(true);
			expect(result?.identity.name).toBe('Alex Morgan');
		}
	});

	it("tells the chat without taking the applicant's name from it", async () => {
		answer(true);
		expect((await writingAnonymity(1, 'personal_agent_chat', application))?.strip).toBe(false);
	});

	it("leaves the applicant's own texts, other entities and named applications alone", async () => {
		answer(true);
		expect(await writingAnonymity(1, 'write_cheat_sheet', application)).toBeNull();
		expect(await writingAnonymity(1, 'write_cover_letter', { type: 'job', id: 3 })).toBeNull();
		expect(await writingAnonymity(1, 'write_cover_letter', null)).toBeNull();
		answer(false);
		expect(await writingAnonymity(1, 'write_cover_letter', application)).toBeNull();
	});
});
