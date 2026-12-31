/**
 * What a page that renders the profile may carry.
 *
 * The page source of a public CV carried the applicant's salary asks, home
 * address, KvK and VAT numbers, and the name of every application-tailored
 * version they had made. Nothing printed any of it, so nothing on the page
 * showed it was there; it is asserted here for the same reason.
 */

import { describe, expect, it, vi } from 'vitest';
import { getTableColumns } from 'drizzle-orm';
import { createProfileFilter } from '#lib/components/ProfileDisplay/profile-filter.ts';
import { profiles } from '#lib/server/db/schema.ts';

vi.mock('#lib/server/db/index.ts', () => ({
	db: {},
	dbDirect: {}
}));

const { PAGE_PROFILE_COLUMNS, PORTFOLIO_PROFILE_COLUMNS, PRIVATE_PROFILE_COLUMNS, pageProfile } =
	await import('../page-profile');

/** A version as getProfileByIdentifier loads it. */
function version(id: number, slug: string, name: string, extends_: number[] = [], more = {}) {
	return {
		id,
		slug,
		name,
		status: 'published',
		profile_id: 1,
		toggles: null,
		extension_links: extends_.map((extended_id, i) => ({
			id: id * 10 + i,
			extender_id: id,
			extended_id
		})),
		overrides: [] as unknown[],
		...more
	};
}

function tree() {
	return {
		id: 1,
		slug: 'alex-morgan',
		name: 'Alex Morgan',
		title: 'Engineer',
		user_id: 'u-1',
		salary_employed: { amount: 7000 },
		salary_freelance: { unit: 'hour', amount: 100 },
		street_address: 'Main Street 1',
		postal_code: '1234 AB',
		kvk_number: '12345678',
		vat_id: 'NL000000000B01',
		browser_user_agent: 'Mozilla/5.0',
		field_variants: [{ id: 5, field: 'title', text: 'Another title' }],
		work_experiences: [{ id: 3, name: 'Acme' }],
		profile_versions: [
			version(10, 'fullstack', 'Full-stack Engineer'),
			version(11, 'app-92', 'Automation Engineer — Some Employer', [10], {
				overrides: [
					{
						id: 1,
						version_id: 11,
						entity_type: 'work_experience',
						entity_id: 3,
						action: 'include',
						sort: 0,
						reason: 'the most relevant thing for this job',
						source: 'ai'
					}
				]
			}),
			version(12, 'app-81', 'AI Engineer — Another Employer', [10])
		]
	};
}

describe('PAGE_PROFILE_COLUMNS and PRIVATE_PROFILE_COLUMNS', () => {
	it('decide about every column of the profile row, once', () => {
		const decided = [...PAGE_PROFILE_COLUMNS, ...PRIVATE_PROFILE_COLUMNS];
		expect(new Set(decided).size).toBe(decided.length);
		// A column in neither list fails here: decide whether a page may carry
		// it, and put it in one of them.
		expect([...decided].sort()).toEqual(Object.keys(getTableColumns(profiles)).sort());
	});
});

describe('pageProfile', () => {
	it('leaves out the private columns and the wording library', () => {
		const page = pageProfile(tree(), 11) as Record<string, unknown>;
		for (const column of PRIVATE_PROFILE_COLUMNS) expect(page).not.toHaveProperty(column);
		expect(page).not.toHaveProperty('field_variants');
		expect(page.name).toBe('Alex Morgan');
		expect(page.work_experiences).toEqual([{ id: 3, name: 'Acme' }]);
	});

	it('carries only the versions the page renders with, without their names or reasons', () => {
		const page = pageProfile(tree(), 11);
		expect(page.profile_versions.map((v) => v.slug)).toEqual(['fullstack', 'app-92']);
		expect(JSON.stringify(page)).not.toContain('Employer');
		expect(page.profile_versions[1].overrides).toEqual([
			{ entity_type: 'work_experience', entity_id: 3, action: 'include', sort: 0 }
		]);
		expect(JSON.stringify(page)).not.toContain('relevant');
	});

	it('carries no version for a page that renders none', () => {
		expect(pageProfile(tree(), null).profile_versions).toEqual([]);
	});

	it('leaves the tree it was given alone', () => {
		const original = tree();
		pageProfile(original, 11);
		expect(original.salary_employed).toEqual({ amount: 7000 });
		expect(original.profile_versions).toHaveLength(3);
	});
});

/**
 * A document's page carries the rows that document prints. The renderer
 * chooses the same rows again, so what matters here is what is left out: a
 * row its owner tagged off the document must not be in the page at all, since
 * the page's data is readable by anyone who opens its source.
 */
describe('pageProfile for a document', () => {
	function career() {
		return {
			...tree(),
			work_experiences: [
				{
					id: 1,
					name: 'Acme Corp',
					tags: [],
					work_experience_achievements: [
						{ id: 11, description: 'Shipped the thing', tags: [] },
						{ id: 12, description: 'A line for the CV only', tags: ['cv'] },
						{ id: 13, description: 'A line kept off every document', tags: ['!resume', '!cv'] }
					],
					work_experience_technologies: [
						{ id: 21, name: 'TypeScript', tags: [] },
						{ id: 22, name: 'A tool kept off the resume', tags: ['!resume'] }
					],
					work_experience_projects: [
						{ id: 31, name: 'A project under the role', tags: [] },
						{ id: 32, name: 'A project kept off every document', tags: ['!resume', '!cv'] }
					]
				},
				{ id: 2, name: 'A role kept off every document', tags: ['!resume', '!cv'] },
				{ id: 3, name: 'A role for one version', tags: ['app-81'] }
			],
			tech_skill_categories: [
				{
					id: 1,
					name: 'Languages',
					tags: [],
					tech_skills: [
						{ id: 41, name: 'Python', tags: [] },
						{ id: 42, name: 'A skill kept off every document', tags: ['!resume', '!cv'] }
					]
				},
				{ id: 2, name: 'A category for the CV', tags: ['cv'], tech_skills: [] }
			],
			side_projects: [
				{ id: 1, name: 'Open project', tags: [] },
				{ id: 2, name: 'A side project kept off the resume', tags: ['!resume'] }
			],
			educations: [{ id: 1, name: 'A degree kept off the resume', tags: ['!resume'] }],
			certificates: [{ id: 1, name: 'A certificate for the CV', tags: ['cv'] }],
			references: [{ id: 1, name: 'A referee', text: 'What a referee said' }],
			highlights: [{ id: 1, text: 'A line for the portfolio site' }],
			languages: [{ id: 1, name: 'English' }]
		};
	}

	const text = (page: unknown) => JSON.stringify(page);

	it('carries no row the resume leaves out', () => {
		const page = text(pageProfile(career(), null, null, 'resume'));
		expect(page).toContain('Acme Corp');
		expect(page).toContain('Shipped the thing');
		expect(page).toContain('TypeScript');
		expect(page).toContain('Python');
		expect(page).toContain('Open project');
		expect(page).toContain('A project under the role');
		expect(page).toContain('English');
		for (const hidden of [
			'kept off every document',
			'kept off the resume',
			'for the CV',
			'for one version',
			// References print on the CV, not the resume.
			'What a referee said',
			// No document prints the highlights.
			'for the portfolio site'
		]) {
			expect(page).not.toContain(hidden);
		}
	});

	it('carries what the CV prints, and still not what is off every document', () => {
		const page = text(pageProfile(career(), null, null, 'cv'));
		for (const shown of [
			'A line for the CV only',
			'A tool kept off the resume',
			'A category for the CV',
			'A side project kept off the resume',
			'A degree kept off the resume',
			'A certificate for the CV',
			'What a referee said'
		]) {
			expect(page).toContain(shown);
		}
		expect(page).not.toContain('kept off every document');
		expect(page).not.toContain('for one version');
	});

	it('follows the version: its own tags and its per-item decisions', () => {
		const withVersion = career();
		// Version 12 is `app-81`: the role tagged for it comes in, and its
		// override takes the first role out.
		withVersion.profile_versions[2].overrides = [
			{ id: 9, version_id: 12, entity_type: 'work_experience', entity_id: 1, action: 'exclude' }
		];
		const page = text(pageProfile(withVersion, 12, null, 'resume'));
		expect(page).toContain('A role for one version');
		expect(page).not.toContain('Acme Corp');
	});

	it('carries the whole tree for a page that names no document, as before', () => {
		const page = text(pageProfile(career(), null));
		expect(page).toContain('kept off every document');
		expect(page).toContain('for the portfolio site');
	});

	it('leaves the tree it was given alone', () => {
		const original = career();
		pageProfile(original, null, null, 'resume');
		expect(original.work_experiences).toHaveLength(3);
		expect(original.work_experiences[0].work_experience_achievements).toHaveLength(3);
		expect(original.highlights).toHaveLength(1);
	});
});

/** The columns, which the renderers hide by the same toggles and the page still carried. */
describe('the contact details a page carries (SEC-012)', () => {
	const CONTACT = {
		email_address: 'alex@example.com',
		phone_number: '+31 6 0000 0000',
		location: 'Utrecht',
		location_url: 'https://maps.example.com/utrecht',
		location_timezone: 'CET',
		country_code: 'NL',
		personal_website: 'https://alex.example.com',
		linkedin_profile: 'https://linkedin.example.com/alex',
		github_profile: 'https://github.example.com/alex',
		nationality: 'Dutch'
	};
	const withToggles = (base: string[], own: string[]) => ({
		...tree(),
		...CONTACT,
		profile_versions: [
			version(10, 'fullstack', 'Full-stack', [], { toggles: base }),
			version(11, 'app-92', 'Tailored', [10], { toggles: own })
		]
	});

	it('are on a document as far as its version shows them', () => {
		const page = pageProfile(
			withToggles(['hide:phone', 'hide:location'], ['hide:github']),
			11,
			null,
			'cv'
		);
		expect(page).toMatchObject({
			email_address: CONTACT.email_address,
			personal_website: CONTACT.personal_website,
			linkedin_profile: CONTACT.linkedin_profile,
			phone_number: null,
			location: null,
			location_url: null,
			location_timezone: null,
			country_code: null,
			github_profile: null
		});
	});

	it('are back on the document of a version that shows what its base hides', () => {
		const page = pageProfile(
			withToggles(['hide:phone', 'hide:location'], ['show:phone']),
			11,
			null,
			'cv'
		);
		expect(page).toMatchObject({ phone_number: CONTACT.phone_number, location: null });
	});

	it('include a profile on another site only on its own documents, where the version shows it', () => {
		const other = (id: string, documents: string[]) => ({
			id,
			name: id,
			url: `https://${id}.example.com/alex`,
			documents
		});
		const source = {
			...withToggles(['hide:other:b'], []),
			other_profiles: [
				other('a', ['resume', 'cv']),
				other('b', ['cv']),
				other('c', []),
				other('d', ['cv'])
			]
		};
		const ids = (page: { other_profiles: Array<{ id: string }> }) =>
			page.other_profiles.map((p) => p.id);
		expect(ids(pageProfile(source, 11, null, 'cv'))).toEqual(['a', 'd']);
		expect(ids(pageProfile(source, 11, null, 'resume'))).toEqual(['a']);
		expect(ids(pageProfile(source, 11))).toEqual(['a', 'b', 'c', 'd']);
	});

	it('include the nationality only where a version prints it', () => {
		expect(pageProfile(withToggles([], []), 11, null, 'cv').nationality).toBeNull();
		expect(pageProfile(withToggles([], []), null, null, 'cv').nationality).toBeNull();
		expect(pageProfile(withToggles(['nationality'], []), 11, null, 'cv').nationality).toBe('Dutch');
	});

	it('are on a portfolio page only where the site prints them', () => {
		const page = pageProfile(withToggles([], []), 11) as Record<string, unknown>;
		expect(page.email_address).toBe(CONTACT.email_address);
		for (const column of PAGE_PROFILE_COLUMNS) {
			if (!PORTFOLIO_PROFILE_COLUMNS.includes(column)) expect(page[column] ?? null).toBeNull();
		}
		expect(page.nationality).toBeNull();
		expect(page.location_timezone).toBeNull();
	});
});

describe('the tags on a document’s rows (SEC-012)', () => {
	it('stay on the server, and the same rows print without them', () => {
		const tagged = {
			...tree(),
			work_experiences: [
				{
					id: 3,
					name: 'Acme',
					tags: ['fullstack', 'app-92'],
					start_date: new Date(0),
					work_experience_projects: [{ id: 4, name: 'Billing', tags: ['app-92'] }]
				}
			]
		};
		const page = pageProfile(tagged, 11, null, 'resume');
		expect(JSON.stringify(page.work_experiences)).not.toContain('tags');
		expect(page.work_experiences[0].start_date).toEqual(new Date(0));
		const { filterOnTags } = createProfileFilter(page.profile_versions, 'resume', 11, '');
		expect(filterOnTags(page.work_experiences)).toHaveLength(1);
		expect(page.work_experiences[0].work_experience_projects).toEqual([{ id: 4, name: 'Billing' }]);
	});
});
