import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';
import StructuredResume from './StructuredResume.svelte';

type Profile = ComponentProps<typeof StructuredResume>['profile'];

/**
 * The certificate block of the renderer every DB-backed template goes through.
 *
 * Until 2026-09-26 it printed contact details, work, education and skills, and
 * no certificate at all: a certificate reached the default layout only, so on a
 * branded CV the section simply did not exist.
 */

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/p/alex-morgan/cv') } }));

const profile = (certificates: NonNullable<Profile['certificates']>): Profile => ({
	name: 'Alex Morgan',
	title: null,
	subtitle: null,
	email_address: null,
	phone_number: null,
	location: null,
	personal_website: null,
	linkedin_profile: null,
	github_profile: null,
	summary: null,
	work_experiences: [],
	educations: [],
	tech_skill_categories: [],
	profile_versions: [],
	certificates
});

describe('StructuredResume — certificates', () => {
	test('prints each certificate on its own line, validity as years', () => {
		render(StructuredResume, {
			props: {
				config: {},
				profile: profile([
					{
						name: 'Certified Kubernetes Administrator',
						issuer: 'The Linux Foundation',
						date: '2023-03-15',
						expiry_date: '2025-03-15'
					},
					{ name: 'PRINCE2 Foundation', issuer: null, date: '2019-06-01', expiry_date: null }
				])
			}
		});

		expect(screen.getByText('Certificates')).toBeTruthy();
		expect(
			screen.getByText('Certified Kubernetes Administrator – The Linux Foundation, 2023 - 2025')
		).toBeTruthy();
		expect(screen.getByText('PRINCE2 Foundation – 2019')).toBeTruthy();
	});

	test('prints no section for a profile without certificates', () => {
		render(StructuredResume, { props: { config: {}, profile: profile([]) } });
		expect(screen.queryByText('Certificates')).toBeNull();
	});

	/**
	 * Tags, since 2026-10-05. Before, a certificate had none and this renderer
	 * printed every one on every document, so one meant for the CV could only be
	 * kept off a resume by deleting it.
	 */
	describe('tags', () => {
		const tagged = (tags: string[] | null): Profile => ({
			...profile([
				{ name: 'PRINCE2 Foundation', issuer: null, date: '2019-06-01', expiry_date: null, tags },
				{ name: 'AWS Solutions Architect', issuer: null, date: '2022-01-10', expiry_date: null }
			]),
			profile_versions: [{ id: 5, slug: 'senior', toggles: [], extension_links: [] }]
		});

		test('keeps one tagged for the CV off the resume, and prints it on the CV', () => {
			const { unmount } = render(StructuredResume, {
				props: { config: {}, type: 'resume', profile: tagged(['cv']) }
			});
			expect(screen.queryByText('PRINCE2 Foundation – 2019')).toBeNull();
			expect(screen.getByText('AWS Solutions Architect – 2022')).toBeTruthy();
			unmount();

			render(StructuredResume, { props: { config: {}, type: 'cv', profile: tagged(['cv']) } });
			expect(screen.getByText('PRINCE2 Foundation – 2019')).toBeTruthy();
		});

		test('prints one tagged onto a version on that version and not the plain document', () => {
			const { unmount } = render(StructuredResume, {
				props: { config: {}, type: 'resume', versionId: 5, profile: tagged(['senior']) }
			});
			expect(screen.getByText('PRINCE2 Foundation – 2019')).toBeTruthy();
			unmount();

			render(StructuredResume, {
				props: { config: {}, type: 'resume', profile: tagged(['senior']) }
			});
			expect(screen.queryByText('PRINCE2 Foundation – 2019')).toBeNull();
		});

		test('keeps one hidden from a version off that version only', () => {
			const { unmount } = render(StructuredResume, {
				props: { config: {}, type: 'resume', versionId: 5, profile: tagged(['!senior']) }
			});
			expect(screen.queryByText('PRINCE2 Foundation – 2019')).toBeNull();
			unmount();

			render(StructuredResume, {
				props: { config: {}, type: 'resume', profile: tagged(['!senior']) }
			});
			expect(screen.getByText('PRINCE2 Foundation – 2019')).toBeTruthy();
		});

		test('drops the heading when none of them prints', () => {
			const profileOnly: Profile = {
				...profile([
					{
						name: 'PRINCE2 Foundation',
						issuer: null,
						date: '2019-06-01',
						expiry_date: null,
						tags: ['!resume', '!cv']
					}
				])
			};
			render(StructuredResume, { props: { config: {}, type: 'resume', profile: profileOnly } });
			expect(screen.queryByText('Certificates')).toBeNull();
		});
	});
});

/**
 * The references block, added 2026-10-05. Before, this renderer printed none,
 * so a branded resume could not carry one even for a job that asked for them.
 * Same rule as the default layout: the CV prints them, the resume prints the
 * ones its version decided to show.
 */
describe('StructuredResume — references', () => {
	const references = [
		{
			id: 13,
			author: 'Eva Bakker',
			author_position: 'Co-founder of Tulip Labs',
			text: 'Alex took ownership of our platform.'
		},
		{ id: 14, author: 'Noël de Vries', author_position: null, text: 'A pleasure to work with.' }
	];
	const withReferences = (overrides: Array<Record<string, unknown>> = []): Profile => ({
		...profile([]),
		references,
		profile_versions: [{ id: 5, slug: 'app-91', toggles: [], extension_links: [], overrides }]
	});

	test('prints none on a resume whose version decided nothing about them', () => {
		render(StructuredResume, {
			props: { config: {}, type: 'resume', versionId: 5, profile: withReferences() }
		});
		expect(screen.queryByText('References')).toBeNull();
		expect(screen.queryByText('Eva Bakker, Co-founder of Tulip Labs')).toBeNull();
	});

	test('prints every reference on a CV, with the note that contact details are on request', () => {
		render(StructuredResume, {
			props: { config: {}, type: 'cv', versionId: 5, profile: withReferences() }
		});
		expect(screen.getByText('References')).toBeTruthy();
		expect(screen.getByText('Eva Bakker, Co-founder of Tulip Labs')).toBeTruthy();
		expect(screen.getByText('“Alex took ownership of our platform.”')).toBeTruthy();
		// No position, no dangling comma.
		expect(screen.getByText('Noël de Vries')).toBeTruthy();
		expect(screen.getByText('Contact details available upon request')).toBeTruthy();
	});

	test('prints the one this resume’s version put on, in the document’s language', () => {
		render(StructuredResume, {
			props: {
				config: {},
				type: 'resume',
				versionId: 5,
				locale: 'nl',
				profile: withReferences([{ entity_type: 'reference', entity_id: 13, action: 'include' }])
			}
		});
		expect(screen.getByText('Referenties')).toBeTruthy();
		expect(screen.getByText('Eva Bakker, Co-founder of Tulip Labs')).toBeTruthy();
		expect(screen.queryByText('Noël de Vries')).toBeNull();
	});
});

/**
 * The optional parts a template prints, read from its config (DocumentSections)
 * the way tailoring and coverage read them. Until 2026-10-11 this renderer had
 * no projects section, and the TECH line printed on every template; a template
 * that says nothing now prints both.
 */
describe('StructuredResume — the parts a template prints', () => {
	const withWork = (): Profile => ({
		...profile([]),
		work_experiences: [
			{
				name: 'Initech',
				location: null,
				position: 'Lead Engineer',
				start_date: '2015-09-01',
				end_date: '2025-03-01',
				headline: null,
				tags: null,
				work_experience_achievements: [],
				work_experience_technologies: [{ name: 'Django' }, { name: 'React' }]
			}
		],
		side_projects: [
			{
				name: 'StateKit',
				url: 'https://github.com/amorgan-dev/state-lib',
				start_date: '2020-04-01',
				end_date: null,
				summary: 'State management for Lit web components.',
				tags: null
			},
			{
				name: 'Chordbook',
				url: null,
				start_date: '2012-01-01',
				end_date: '2013-01-01',
				summary: 'A chord trainer.',
				tags: ['!resume']
			}
		]
	});

	// The description and outcome are the complete profile's; a CV has room for
	// the summary (sjs-ops planning/PROJECT-SUMMARIES.md).
	test('prints a role project by its line and summary, not its whole story', () => {
		const tree = withWork();
		tree.work_experiences![0].work_experience_projects = [
			{
				name: 'Checkout rewrite',
				project_role: 'Tech lead',
				start_date: null,
				end_date: null,
				summary: 'Rebuilt the checkout in SvelteKit.',
				description: 'A long story about the checkout.',
				outcome: 'Checkout time halved.',
				tags: null
			} as never
		];
		render(StructuredResume, { props: { config: {}, type: 'resume', profile: tree } });
		expect(screen.getByText('Checkout rewrite | Tech lead')).toBeTruthy();
		expect(screen.getByText('Rebuilt the checkout in SvelteKit.')).toBeTruthy();
		expect(screen.queryByText('A long story about the checkout.')).toBeNull();
		expect(screen.queryByText('Checkout time halved.')).toBeNull();
	});

	test('prints the TECH line and the side projects when the config says nothing', () => {
		render(StructuredResume, { props: { config: {}, type: 'resume', profile: withWork() } });
		expect(screen.getByText('Django, React')).toBeTruthy();
		expect(screen.getByText('Side projects')).toBeTruthy();
		expect(screen.getByText('StateKit')).toBeTruthy();
	});

	test('leaves the side projects off a template that says so, as a branded template does', () => {
		render(StructuredResume, {
			props: {
				config: { sections: { technologies: true, sideProjects: false } },
				type: 'resume',
				profile: withWork()
			}
		});
		expect(screen.getByText('Django, React')).toBeTruthy();
		expect(screen.queryByText('Side projects')).toBeNull();
		expect(screen.queryByText('StateKit')).toBeNull();
	});

	test('prints them through the same tags, in the document’s language', () => {
		render(StructuredResume, {
			props: {
				config: { sections: { sideProjects: true } },
				type: 'resume',
				locale: 'nl',
				profile: withWork()
			}
		});
		expect(screen.getByText('Nevenprojecten')).toBeTruthy();
		expect(screen.getByText('StateKit')).toBeTruthy();
		expect(screen.getByText('04/2020 - Heden')).toBeTruthy();
		expect(screen.getByText('State management for Lit web components.')).toBeTruthy();
		expect(screen.getByText('https://github.com/amorgan-dev/state-lib')).toBeTruthy();
		// Kept off resumes by its own tag, as the default layout keeps it off.
		expect(screen.queryByText('Chordbook')).toBeNull();
	});

	test("prints a side project's role where a role's company goes, and nothing without one", () => {
		const base = withWork();
		const sides = base.side_projects ?? [];
		const { container } = render(StructuredResume, {
			props: {
				config: {},
				type: 'resume',
				profile: {
					...base,
					side_projects: [
						{ ...sides[0], project_role: 'Creator and maintainer' },
						{ ...sides[1], tags: null }
					]
				}
			}
		});
		expect(screen.getByText('Chordbook')).toBeTruthy();
		const projects = container.querySelector('.projects');
		expect(
			[...(projects?.querySelectorAll('.job-co') ?? [])].map((el) => el.textContent?.trim())
		).toEqual(['Creator and maintainer']);
	});

	test('leaves the TECH line off a template that turns it off', () => {
		render(StructuredResume, {
			props: {
				config: { sections: { technologies: false } },
				type: 'resume',
				profile: withWork()
			}
		});
		expect(screen.getByText('Lead Engineer')).toBeTruthy();
		expect(screen.queryByText('Django, React')).toBeNull();
		expect(screen.queryByText('TECH:')).toBeNull();
	});
});

describe('StructuredResume — a document without a name', () => {
	// What an anonymous version renders (server/profile/anonymity.ts): the tree
	// arrives with no name, and the heading must not.
	test('leads with the title, printed once', () => {
		render(StructuredResume, {
			props: { config: {}, profile: { ...profile([]), name: null, title: 'Senior Engineer' } }
		});

		expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Senior Engineer');
		expect(screen.getAllByText('Senior Engineer')).toHaveLength(1);
	});

	test('keeps the title under the name when there is one', () => {
		render(StructuredResume, {
			props: { config: {}, profile: { ...profile([]), title: 'Senior Engineer' } }
		});

		expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Alex Morgan');
		expect(screen.getByText('Senior Engineer')).toBeTruthy();
	});
});

/**
 * A role's headline on a template that appends where it was done.
 * Before `work_mode`, a remote role kept "remote" in its location, and the line
 * ended "…judged by senior engineers in Austin, US (remote).", which put the
 * engineers in Austin.
 */
describe('StructuredResume — the lead line on a template that appends the place', () => {
	const withRole = (role: Partial<Profile['work_experiences'][number]>): Profile => ({
		...profile([]),
		work_experiences: [
			{
				name: 'Acme',
				location: 'Austin, US',
				position: 'Code Reviewer',
				start_date: '2026-10-01',
				end_date: null,
				headline: 'Reviews code changes judged by senior engineers',
				tags: null,
				...role
			}
		]
	});
	const config = { rules: { appendLocationToHeadline: true } };

	test('names the employer before the place on a remote role, in the document’s language', () => {
		const { unmount } = render(StructuredResume, {
			props: { config, type: 'cv', profile: withRole({ work_mode: 'remote' }) }
		});
		expect(
			screen.getByText(
				'Reviews code changes judged by senior engineers, remote for Acme in Austin, US.'
			)
		).toBeTruthy();
		unmount();

		render(StructuredResume, {
			props: {
				config,
				type: 'cv',
				locale: 'nl',
				profile: withRole({
					work_mode: 'remote',
					location: 'Austin, VS',
					headline: 'Reviewt codewijzigingen'
				})
			}
		});
		expect(
			screen.getByText('Reviewt codewijzigingen, remote voor Acme in Austin, VS.')
		).toBeTruthy();
	});

	test('prints a role that has not said exactly as before', () => {
		render(StructuredResume, { props: { config, type: 'cv', profile: withRole({}) } });
		expect(
			screen.getByText('Reviews code changes judged by senior engineers in Austin, US.')
		).toBeTruthy();
	});

	test('ends on the employer on a version that leaves remote places out', () => {
		render(StructuredResume, {
			props: {
				config,
				type: 'cv',
				versionId: 5,
				profile: {
					...withRole({ work_mode: 'remote' }),
					profile_versions: [
						{ id: 5, slug: 'local', toggles: ['remote-without-place'], extension_links: [] }
					]
				}
			}
		});
		expect(
			screen.getByText('Reviews code changes judged by senior engineers, remote for Acme.')
		).toBeTruthy();
	});

	test('prints no place on a template that does not append it', () => {
		render(StructuredResume, {
			props: { config: {}, type: 'cv', profile: withRole({ work_mode: 'remote' }) }
		});
		expect(screen.getByText('Reviews code changes judged by senior engineers.')).toBeTruthy();
	});
});

/**
 * The PDF export moves a role a page break splits onto the next page, and finds
 * the roles by this attribute (server/profile/page-breaks.ts). Without it the
 * export prints as if the feature did not exist, and nothing else would say so.
 */
describe('StructuredResume — the entries the PDF export keeps whole', () => {
	test('marks every role, and no side project', () => {
		const role = (name: string) => ({
			name,
			location: null,
			position: 'Engineer',
			start_date: '2020-01-01',
			end_date: null,
			headline: null,
			tags: null,
			work_experience_achievements: [{ description: `Built ${name}`, tags: null }]
		});
		const { container } = render(StructuredResume, {
			props: {
				config: {},
				type: 'resume',
				profile: {
					...profile([]),
					work_experiences: [role('Acme'), role('Globex')],
					side_projects: [
						{
							name: 'StateKit',
							url: null,
							start_date: '2020-04-01',
							end_date: null,
							summary: 'State management for Lit web components.',
							tags: null
						}
					]
				}
			}
		});
		const marked = [...container.querySelectorAll('[data-keep-whole]')];
		expect(marked.map((el) => el.querySelector('.job-co')?.textContent)).toEqual([
			'Acme',
			'Globex'
		]);
	});
});

describe('StructuredResume — profiles on other sites', () => {
	const others = [
		{ id: 'a1', name: 'Code', url: 'https://gitlab.com/alex', documents: ['resume'] },
		{ id: 'b1', name: 'npm', url: 'https://www.npmjs.com/~alex', documents: ['cv'] },
		{ id: 'c1', name: 'Blog', url: 'https://alex.example.com', documents: ['resume', 'cv'] }
	];

	test('prints every one on this document in the contact block', () => {
		render(StructuredResume, {
			props: { config: {}, profile: { ...profile([]), other_profiles: others } }
		});
		expect(screen.getByText('https://gitlab.com/alex')).toBeTruthy();
		expect(screen.getByText('https://alex.example.com')).toBeTruthy();
		expect(screen.queryByText('https://www.npmjs.com/~alex')).toBeNull();
	});
});
