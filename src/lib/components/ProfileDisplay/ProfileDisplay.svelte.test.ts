import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';
import ProfileDisplay from './ProfileDisplay.svelte';

type Profile = ComponentProps<typeof ProfileDisplay>['profile'];

/**
 * The references section of the built-in layout.
 *
 * It used to print on the CV and nowhere else, hard-wired, so the resume going
 * to a job that asked for references could not carry them. The CV still prints
 * them all; a resume prints the ones its version decided to show.
 */

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/p/alex-morgan/resume') } }));

const references = [
	{
		id: 13,
		author: 'Eva Bakker',
		author_position: 'Co-founder of Tulip Labs',
		text: 'Alex took ownership of our platform.'
	},
	{ id: 14, author: 'Noël de Vries', author_position: null, text: 'A pleasure to work with.' }
];

const profile = (overrides: Array<Record<string, unknown>> = []): Profile => ({
	name: 'Alex Morgan',
	title: null,
	subtitle: null,
	email_address: null,
	phone_number: null,
	location: null,
	location_url: null,
	personal_website: null,
	linkedin_profile: null,
	github_profile: null,
	summary: null,
	work_experiences: [],
	educations: [],
	languages: [],
	certificates: [],
	references,
	tech_skill_categories: [],
	side_projects: [],
	highlights: [],
	profile_versions: [{ id: 5, slug: 'app-91', toggles: [], extension_links: [], overrides }]
});

describe('ProfileDisplay — references', () => {
	test('prints none on a resume whose version decided nothing about them', () => {
		render(ProfileDisplay, { props: { type: 'resume', versionId: 5, profile: profile() } });
		expect(screen.queryByText('REFERENCES')).toBeNull();
	});

	test('prints them all on a CV', () => {
		render(ProfileDisplay, { props: { type: 'cv', versionId: 5, profile: profile() } });
		expect(screen.getByText('REFERENCES')).toBeTruthy();
		expect(screen.getByText('"Alex took ownership of our platform."')).toBeTruthy();
		expect(screen.getByText('"A pleasure to work with."')).toBeTruthy();
	});

	test('prints the one this resume’s version put on, and no other', () => {
		render(ProfileDisplay, {
			props: {
				type: 'resume',
				versionId: 5,
				profile: profile([{ entity_type: 'reference', entity_id: 13, action: 'include' }])
			}
		});
		expect(screen.getByText('REFERENCES')).toBeTruthy();
		expect(screen.getByText('"Alex took ownership of our platform."')).toBeTruthy();
		expect(screen.queryByText('"A pleasure to work with."')).toBeNull();
		expect(screen.getByText('Contact details available upon request')).toBeTruthy();
	});
});

/**
 * The certificates section, filtered on their tags since 2026-10-05. Before, a
 * certificate had none and printed on every document.
 */
describe('ProfileDisplay — certificates', () => {
	const withCertificates = (tags: string[] | null): Profile => ({
		...profile(),
		references: [],
		certificates: [
			{ name: 'PRINCE2 Foundation', issuer: null, date: '2019-06-01', url: null, tags },
			{ name: 'AWS Solutions Architect', issuer: null, date: '2022-01-10', url: null }
		],
		profile_versions: [{ id: 5, slug: 'senior', toggles: [], extension_links: [] }]
	});

	test('keeps one tagged for the CV off the resume', () => {
		render(ProfileDisplay, { props: { type: 'resume', profile: withCertificates(['cv']) } });
		expect(screen.queryByText('PRINCE2 Foundation')).toBeNull();
		expect(screen.getByText('AWS Solutions Architect')).toBeTruthy();
	});

	test('prints one tagged for the CV on the CV', () => {
		render(ProfileDisplay, { props: { type: 'cv', profile: withCertificates(['cv']) } });
		expect(screen.getByText('PRINCE2 Foundation')).toBeTruthy();
	});

	test('prints one tagged onto a version on that version only', () => {
		const { unmount } = render(ProfileDisplay, {
			props: { type: 'resume', versionId: 5, profile: withCertificates(['senior']) }
		});
		expect(screen.getByText('PRINCE2 Foundation')).toBeTruthy();
		unmount();

		render(ProfileDisplay, { props: { type: 'resume', profile: withCertificates(['senior']) } });
		expect(screen.queryByText('PRINCE2 Foundation')).toBeNull();
	});

	test('drops the heading when none of them prints', () => {
		render(ProfileDisplay, {
			props: {
				type: 'resume',
				profile: {
					...withCertificates(null),
					certificates: [
						{
							name: 'PRINCE2 Foundation',
							issuer: null,
							date: '2019-06-01',
							url: null,
							tags: ['!resume', '!cv']
						}
					]
				}
			}
		});
		expect(screen.queryByText('CERTIFICATES')).toBeNull();
	});

	test('prints name, issuer and year as one comma-separated line', () => {
		render(ProfileDisplay, {
			props: {
				type: 'resume',
				profile: {
					...withCertificates(null),
					certificates: [
						{ name: 'Cloud Practitioner', issuer: 'Example Cloud', date: '2021-05-01', url: null },
						{ name: 'PRINCE2 Foundation', issuer: null, date: '2019-06-01', url: null }
					]
				}
			}
		});
		const line = (name: string) =>
			screen.getByText(name).parentElement!.textContent!.replace(/\s+/g, ' ').trim();
		expect(line('Cloud Practitioner')).toBe('Cloud Practitioner, Example Cloud, 2021');
		expect(line('PRINCE2 Foundation')).toBe('PRINCE2 Foundation, 2019');
	});
});

describe('ProfileDisplay — a document without a name', () => {
	// What an anonymous version renders (server/profile/anonymity.ts): the tree
	// arrives with no name and no nationality.
	test('leads with the title, printed once', () => {
		render(ProfileDisplay, {
			props: {
				type: 'cv',
				versionId: 5,
				profile: { ...profile(), name: null, title: 'Senior Engineer' }
			}
		});
		expect(screen.getByRole('heading', { level: 1 }).textContent?.trim()).toBe('Senior Engineer');
		expect(screen.getAllByText('Senior Engineer')).toHaveLength(1);
	});

	test('prints no nationality heading when there is none to print', () => {
		const withToggle = profile();
		withToggle.profile_versions[0].toggles = ['nationality'];
		render(ProfileDisplay, {
			props: { type: 'cv', versionId: 5, profile: { ...withToggle, nationality: null } }
		});
		expect(screen.queryByText('NATIONALITY')).toBeNull();
	});
});

describe('ProfileDisplay — side projects', () => {
	const project = {
		url: null,
		repo_url: null,
		stars: null,
		end_date: null,
		summary: null,
		tags: null
	};

	test("puts a project's role between its name and its dates, and nothing without one", () => {
		const { container } = render(ProfileDisplay, {
			props: {
				type: 'resume',
				profile: {
					...profile(),
					references: [],
					side_projects: [
						{ ...project, name: 'StateKit', project_role: 'Creator', start_date: '2020-04-01' },
						{ ...project, name: 'Chordbook', start_date: '2012-01-01' }
					]
				}
			}
		});
		const headers = [...container.querySelectorAll('div.font-bold')]
			.map((el) => el.textContent?.replace(/\s+/g, ' ').trim() ?? '')
			.filter((text) => /^(StateKit|Chordbook)/.test(text));

		expect(headers).toHaveLength(2);
		expect(headers[0]).toMatch(/^StateKit \| Creator \| \d/);
		expect(headers[1]).toMatch(/^Chordbook \| \d/);
	});
});

describe('ProfileDisplay — where a role was done', () => {
	const withRole = (role: Record<string, unknown>): Profile => ({
		...profile(),
		work_experiences: [
			{
				name: 'Acme',
				location: 'Austin, US',
				position: 'Code Reviewer',
				start_date: '2024-10-01',
				end_date: '2025-10-01',
				tags: null,
				...role
			}
		]
	});

	test('puts the work mode after the place', () => {
		render(ProfileDisplay, {
			props: { type: 'cv', profile: withRole({ work_mode: 'remote' }) }
		});
		expect(screen.getByText(/^Acme \| Austin, US \(remote\) \| Code Reviewer \| /)).toBeTruthy();
	});

	test('prints an on-site role as its place, and no empty part for a role without one', () => {
		const { unmount } = render(ProfileDisplay, {
			props: { type: 'cv', profile: withRole({ work_mode: 'onsite' }) }
		});
		expect(screen.getByText(/^Acme \| Austin, US \| Code Reviewer \| /)).toBeTruthy();
		unmount();

		render(ProfileDisplay, { props: { type: 'cv', profile: withRole({ location: '' }) } });
		expect(screen.getByText(/^Acme \| Code Reviewer \| /)).toBeTruthy();
	});

	test('prints a remote role as "Remote" on a version that leaves remote places out', () => {
		// Set on the version this one builds on: toggles are read across the chain.
		const versions = [
			{ id: 5, slug: 'local', toggles: ['remote-without-place'], extension_links: [] },
			{
				id: 6,
				slug: 'app-91',
				toggles: [],
				extension_links: [{ id: 1, extended_id: 5, extender_id: 6 }]
			}
		];
		const { unmount } = render(ProfileDisplay, {
			props: {
				type: 'cv',
				versionId: 6,
				profile: { ...withRole({ work_mode: 'remote' }), profile_versions: versions }
			}
		});
		expect(screen.getByText(/^Acme \| Remote \| Code Reviewer \| /)).toBeTruthy();
		unmount();

		render(ProfileDisplay, {
			props: {
				type: 'cv',
				versionId: 6,
				profile: { ...withRole({ work_mode: 'hybrid' }), profile_versions: versions }
			}
		});
		expect(screen.getByText(/^Acme \| Austin, US \(hybrid\) \| Code Reviewer \| /)).toBeTruthy();
	});
});

/**
 * The PDF export moves a role a page break splits onto the next page, and finds
 * the roles by this attribute (server/profile/page-breaks.ts). Without it the
 * export prints as if the feature did not exist, and nothing else would say so.
 */
describe('ProfileDisplay — the entries the PDF export keeps whole', () => {
	test('marks every role', () => {
		const role = (name: string) => ({
			name,
			location: null,
			position: 'Engineer',
			start_date: '2020-01-01',
			end_date: null,
			tags: null,
			work_experience_achievements: [{ description: `Built ${name}`, tags: null }]
		});
		const { container } = render(ProfileDisplay, {
			props: {
				type: 'cv',
				profile: { ...profile(), work_experiences: [role('Acme'), role('Globex')] }
			}
		});
		const marked = [...container.querySelectorAll('[data-keep-whole]')];
		expect(marked.map((el) => el.textContent?.match(/Built \w+/)?.[0])).toEqual([
			'Built Acme',
			'Built Globex'
		]);
	});
});

/**
 * What the page breaks of the PDF rest on. A resume of 2026-12-23 ended page 1 on
 * a project's name with its summary overleaf, and an empty line that fell on a
 * break pushed the next page down.
 */
describe('ProfileDisplay — page breaks', () => {
	const withProject = (): Profile => ({
		...profile(),
		summary: 'Builds things.',
		work_experiences: [
			{
				name: 'Acme',
				location: null,
				position: 'Engineer',
				start_date: '2020-01-01',
				end_date: null,
				tags: null,
				work_experience_achievements: [{ description: 'Built Acme', tags: null }],
				work_experience_projects: [
					{ name: 'Importer', start_date: '2021-01-01', summary: 'Reads the feeds.', tags: null }
				]
			}
		]
	});

	test('keeps a role’s project in one piece with its summary', () => {
		render(ProfileDisplay, { props: { type: 'cv', profile: withProject() } });
		const block = screen.getByText('Reads the feeds.').closest('.break-inside-avoid');
		expect(block?.textContent).toContain('Importer');
		expect(block?.textContent).not.toContain('Built Acme');
	});

	test('spaces its sections with margins, not empty lines', () => {
		const { container } = render(ProfileDisplay, {
			props: { type: 'cv', profile: withProject() }
		});
		expect(container.querySelectorAll('section').length).toBeGreaterThan(0);
		expect(container.querySelectorAll('section br')).toHaveLength(0);
	});
});

describe('ProfileDisplay — profiles on other sites', () => {
	const others = [
		{ id: 'a1', name: 'Code', url: 'https://gitlab.com/alex', documents: ['cv'] },
		{ id: 'b1', name: 'npm', url: 'https://www.npmjs.com/~alex', documents: ['resume'] },
		{ id: 'c1', name: 'Blog', url: 'https://alex.example.com', documents: ['cv'] }
	];

	test('prints the ones on this document its version does not hide, by name', () => {
		render(ProfileDisplay, {
			props: {
				type: 'cv',
				versionId: 5,
				profile: {
					...profile(),
					other_profiles: others,
					profile_versions: [
						{ id: 5, slug: 'senior', toggles: ['hide:other:c1'], extension_links: [] }
					]
				}
			}
		});
		expect(screen.getByText('Code:', { exact: false })).toBeTruthy();
		expect(screen.getByText('https://gitlab.com/alex').getAttribute('href')).toBe(
			'https://gitlab.com/alex'
		);
		expect(screen.queryByText('https://www.npmjs.com/~alex')).toBeNull();
		expect(screen.queryByText('https://alex.example.com')).toBeNull();
	});
});

describe('ProfileDisplay — language', () => {
	test('says "Present" in the language the document is switched to', async () => {
		const education = {
			id: 1,
			institution: 'Acme College',
			area: 'Physics',
			degree: 'BSc',
			start_date: '2022-06-01',
			end_date: null
		};
		const inEnglish = { ...profile(), educations: [education] } as unknown as Profile;
		const { rerender } = render(ProfileDisplay, {
			props: { type: 'cv', versionId: 5, profile: inEnglish, locale: null }
		});
		expect(screen.getByText(/06\/2022 - Present/)).toBeTruthy();
		await rerender({ locale: 'nl' });
		expect(screen.getByText(/06\/2022 - Heden/)).toBeTruthy();
	});
});
