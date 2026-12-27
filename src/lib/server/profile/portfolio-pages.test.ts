import { describe, expect, test } from 'vitest';
import { featuredKey, siteLists, type Row } from '#lib/components/PortfolioSite/site-lists.ts';
import { keySkillLines } from '#lib/components/PortfolioSite/key-skills.ts';
import { withoutTags } from './without-tags';
import { homePageProfile, portfolioHrefs, sitePageProfile } from './portfolio-pages';

/**
 * The public half of a site with a private CV page carries only what it
 * renders. Its data is serialised into the HTML, so anything left in the tree
 * is published whether or not the page prints it: these check the career is
 * not there at all, and that what is there still renders what it did.
 */

function tree(): Row {
	return {
		id: 1,
		name: 'Alex Morgan',
		summary: 'A CV summary.',
		about_me_text: 'About me.',
		profile_versions: [],
		highlights: [
			{ id: 1, type: 'highlight', text: 'Ten years of Python' },
			{ id: 2, type: 'key_skill', text: 'Python, Django' },
			{ id: 3, type: 'contact_for', text: 'Consulting' }
		],
		references: [{ id: 5, author: 'Sam', text: 'Great to work with.' }],
		languages: [{ id: 6, name: 'Dutch' }],
		educations: [{ id: 7, institution: 'Nova College' }],
		certificates: [{ id: 8, name: 'EF SET' }],
		tech_skill_categories: [{ id: 9, name: 'Backend', tech_skills: [{ id: 90, name: 'Go' }] }],
		work_experiences: [
			{
				id: 10,
				name: 'NowCorp',
				position: 'Lead',
				summary: 'Led the team.',
				logo_id: 'logo-uuid',
				tags: null,
				work_experience_achievements: [{ id: 100, description: 'Cut costs 40%' }],
				work_experience_technologies: [{ id: 101, name: 'Celery' }],
				work_experience_projects: [
					{
						id: 11,
						name: 'Payments rewrite',
						description: 'Rewrote the payments.',
						featured: true,
						work_experience_project_technologies: [{ id: 110, name: 'Stripe' }]
					},
					{ id: 12, name: 'Admin cleanup', description: 'Tidied the admin.' }
				]
			},
			{
				id: 20,
				name: 'OldCorp',
				work_experience_achievements: [{ id: 200, description: 'Shipped v1' }],
				work_experience_projects: [{ id: 21, name: 'Legacy port' }]
			}
		],
		side_projects: [
			{ id: 30, name: 'Side A', featured: true, summary: 'A library.' },
			{ id: 31, name: 'Side B', summary: 'A toy.' }
		]
	};
}

describe('homePageProfile', () => {
	test('carries none of the career the CV page keeps', () => {
		const json = JSON.stringify(homePageProfile(tree(), null));
		for (const kept of [
			'A CV summary.',
			'Ten years of Python',
			'Dutch',
			'Nova College',
			'EF SET',
			'Backend',
			'Led the team.',
			'Cut costs 40%',
			'Celery',
			'Admin cleanup',
			'OldCorp',
			'Legacy port',
			'Side B'
		]) {
			expect(json, kept).not.toContain(kept);
		}
	});

	test('keeps the introduction, the quotes and the featured projects whole', () => {
		const home = homePageProfile(tree(), null);
		expect(home.about_me_text).toBe('About me.');
		expect(home.references).toHaveLength(1);
		expect(home.highlights.map((h: Row) => h.type)).toEqual(['contact_for']);
		expect(home.work_experiences).toEqual([
			{
				id: 10,
				name: 'NowCorp',
				sort: undefined,
				logo_id: 'logo-uuid',
				work_experience_projects: [tree().work_experiences[0].work_experience_projects[0]]
			}
		]);
		expect(home.side_projects.map((p: Row) => p.name)).toEqual(['Side A']);
	});

	test('the page still finds the same featured work in what is left', () => {
		const t = tree();
		t.work_experiences[1].featured = true;
		const before = siteLists(t, null).featured;
		const after = siteLists(homePageProfile(t, null), null).featured;
		expect(after.map(featuredKey)).toEqual(['role-11', 'experience-20', 'side-30']);
		expect(after.map(featuredKey)).toEqual(before.map(featuredKey));
		const companies = (featured: typeof before) =>
			featured.flatMap((f) => (f.kind === 'role' ? [f.project.company] : []));
		expect(companies(after)).toEqual(['NowCorp']);
	});

	test('the page keeps the order Selected work was given by hand', () => {
		const t = tree();
		t.work_experiences[1].featured = true;
		t.work_experiences[1].featured_sort = 0;
		t.side_projects[0].featured_sort = 1;
		t.work_experiences[0].work_experience_projects[0].featured_sort = 2;
		const after = siteLists(homePageProfile(t, null), null).featured;
		expect(after.map(featuredKey)).toEqual(['experience-20', 'side-30', 'role-11']);
	});

	test('a featured role keeps what its slide prints, and none of its other projects', () => {
		const t = tree();
		Object.assign(t.work_experiences[1], {
			featured: true,
			position: 'Engineer',
			start_date: '2010-01-01',
			end_date: '2014-08-08',
			summary: 'Built the first version.',
			location: 'Utrecht',
			work_experience_technologies: [{ id: 201, name: 'Perl' }]
		});
		const home = homePageProfile(t, null);
		const role = home.work_experiences.find((r: Row) => r.id === 20);

		expect(role).toMatchObject({
			featured: true,
			position: 'Engineer',
			start_date: '2010-01-01',
			end_date: '2014-08-08',
			summary: 'Built the first version.',
			work_experience_achievements: [{ id: 200, description: 'Shipped v1' }],
			work_experience_technologies: [{ id: 201, name: 'Perl' }],
			work_experience_projects: []
		});
		const json = JSON.stringify(home);
		for (const kept of ['Legacy port', 'Utrecht', 'Led the team.', 'Cut costs 40%', 'Celery']) {
			expect(json, kept).not.toContain(kept);
		}
	});

	test('what a featured entry switched off the site stays on the server', () => {
		const t = tree();
		Object.assign(t.work_experiences[1], {
			featured: true,
			work_experience_achievements: [
				{ id: 200, description: 'Shipped v1', fa_icon: 'rocket' },
				{ id: 201, description: 'A confidential detail', tags: ['!portfolio'] }
			],
			work_experience_technologies: [
				{ id: 202, name: 'Perl' },
				{ id: 203, name: 'InternalTool', tags: ['!portfolio'] }
			]
		});
		t.work_experiences[0].work_experience_projects[0].work_experience_project_technologies.push({
			id: 111,
			name: 'SecretVendor',
			tags: ['!portfolio']
		});
		t.side_projects[0].side_project_technologies = [
			{ id: 300, name: 'Rust' },
			{ id: 301, name: 'HiddenLib', tags: ['!portfolio'] }
		];

		const home = homePageProfile(t, null);
		const json = JSON.stringify(home);
		for (const kept of ['A confidential detail', 'InternalTool', 'SecretVendor', 'HiddenLib']) {
			expect(json, kept).not.toContain(kept);
		}
		const role = home.work_experiences.find((r: Row) => r.id === 20);
		expect(role.work_experience_achievements).toEqual([{ id: 200, description: 'Shipped v1' }]);
		expect(role.work_experience_technologies).toEqual([{ id: 202, name: 'Perl' }]);
		// And the page shows from that what it showed from the whole tree.
		const slides = (tree: Row) =>
			siteLists(tree, null).featured.map((f) => {
				if (f.kind !== 'experience') return featuredKey(f);
				return [featuredKey(f), f.role.work_experience_achievements.length];
			});
		expect(slides(home)).toEqual(['role-11', ['experience-20', 1], 'side-30']);
	});

	test('a featured project switched off the site does not ride along', () => {
		const t = tree();
		t.work_experiences[0].work_experience_projects[0].tags = ['!portfolio'];
		const home = homePageProfile(t, null);
		expect(home.work_experiences).toEqual([]);
		expect(JSON.stringify(home)).not.toContain('Payments rewrite');
	});

	test('carries the skills the Key skills box names, and nothing else of the Skills', () => {
		const t = tree();
		t.tech_skill_categories = [
			{
				id: 9,
				name: 'Backend',
				note: 'A private hint',
				fa_icon: 'python',
				tech_skills: [
					{ id: 90, name: 'Go', level: 'Expert', years_experience: 9 },
					{ id: 91, name: 'Secret framework', tags: ['!portfolio'] },
					{ id: 92, name: 'Rust' },
					{ id: 93, name: 'Zig', tags: ['!resume', '!cv'] },
					{ id: 94, name: 'Elixir' },
					{ id: 95, name: 'Flask' }
				]
			},
			{
				id: 8,
				name: 'Off the site',
				tags: ['!portfolio'],
				tech_skills: [{ id: 80, name: 'Cobol' }]
			}
		];
		const home = homePageProfile(t, null);
		expect(home.tech_skill_categories).toEqual([
			{
				id: 9,
				fa_icon: 'python',
				tech_skills: [
					{ id: 90, name: 'Go' },
					{ id: 92, name: 'Rust' },
					{ id: 93, name: 'Zig' },
					{ id: 94, name: 'Elixir' }
				]
			}
		]);
		const json = JSON.stringify(home);
		for (const kept of [
			'Backend',
			'A private hint',
			'Expert',
			'Secret framework',
			'Flask',
			'Cobol'
		]) {
			expect(json, kept).not.toContain(kept);
		}
		// And the box says from that what it said from the whole tree.
		const box = (tree: Row) => keySkillLines(siteLists(tree, null).skillCategories);
		expect(box(home)).toEqual([{ key: 9, text: 'Go, Rust, Zig, Elixir', icon: 'python' }]);
		expect(box(home)).toEqual(box(t));
	});
});

describe('portfolioHrefs', () => {
	test('keeps the language for everyone and the preview only for the owner', () => {
		const url = new URL('https://x/p/alex/portfolio?lang=nl&theme=draft&version=ai&t=secret');
		expect(portfolioHrefs('alex', url, false)).toEqual({
			home: '/p/alex/portfolio?lang=nl',
			cv: '/p/alex/portfolio/cv?lang=nl'
		});
		expect(portfolioHrefs('alex', url, true)).toEqual({
			home: '/p/alex/portfolio?lang=nl&theme=draft&version=ai',
			cv: '/p/alex/portfolio/cv?lang=nl&theme=draft&version=ai'
		});
	});

	test('never carries a token along', () => {
		const url = new URL('https://x/p/alex/portfolio?t=secret');
		expect(portfolioHrefs('alex', url, true).cv).toBe('/p/alex/portfolio/cv');
	});
});

/**
 * A page that prints the whole site carries the rows the site shows. The
 * layout chooses the same rows again; what matters is that a row switched off
 * the site is not in the page's data, which anyone can read.
 */
describe('the tags of what a page shows (SEC-012)', () => {
	const shown = () => {
		const t = tree();
		t.side_projects[0].tags = ['app-91', 'portfolio'];
		t.highlights.push({ id: 99, type: 'contact_for', text: 'Off the site', tags: ['!portfolio'] });
		t.references.push({ id: 98, text: 'Off the site', tags: ['app-91'] });
		return t;
	};
	// Version 1 is app-91, so its rows are on the page.
	const versions = [{ id: 1, slug: 'app-91', toggles: [], extension_links: [] }];

	test.each([
		['the public half', homePageProfile],
		['the whole site', sitePageProfile]
	])('stay on the server for %s, and the row stays on the page', (_name, cut) => {
		const page = cut({ ...shown(), profile_versions: versions }, 1);
		expect(JSON.stringify({ ...page, profile_versions: [] })).not.toContain('tags');
		expect(JSON.stringify({ ...page, profile_versions: [] })).not.toContain('app-91');
		expect(siteLists(page, 1).sideProjects.map((p) => p.name)).toContain('Side A');
	});

	test('a row they keep off the site does not come back without them', () => {
		const page = homePageProfile(shown(), null);
		expect(JSON.stringify(page)).not.toContain('Off the site');
	});
});

describe('sitePageProfile', () => {
	const OFF = ['!portfolio'];

	function site() {
		return {
			name: 'Alex Morgan',
			profile_versions: [],
			work_experiences: [
				{
					id: 1,
					name: 'Acme Corp',
					tags: [],
					work_experience_achievements: [
						{ id: 11, description: 'Shipped the thing', tags: [] },
						{ id: 12, description: 'An achievement off the site', tags: OFF }
					],
					work_experience_technologies: [
						{ id: 21, name: 'TypeScript', tags: [] },
						{ id: 22, name: 'A technology off the site', tags: OFF }
					],
					work_experience_projects: [
						{
							id: 31,
							name: 'Billing rewrite',
							tags: [],
							work_experience_project_technologies: [
								{ id: 41, name: 'Postgres', tags: [] },
								{ id: 42, name: 'A project technology off the site', tags: OFF }
							]
						},
						{ id: 32, name: 'A project off the site', tags: OFF }
					]
				},
				{ id: 2, name: 'A role off the site', tags: OFF }
			],
			side_projects: [
				{
					id: 1,
					name: 'Open project',
					tags: [],
					side_project_technologies: [
						{ id: 51, name: 'A side technology off the site', tags: OFF }
					],
					side_project_achievements: [{ id: 61, description: 'Printed as it is' }]
				},
				{ id: 2, name: 'A side project off the site', tags: OFF }
			],
			tech_skill_categories: [
				{
					id: 1,
					name: 'Languages',
					tags: [],
					tech_skills: [
						{ id: 71, name: 'Python', tags: [] },
						{ id: 72, name: 'A skill off the site', tags: OFF }
					]
				},
				{
					id: 2,
					name: 'A category with nothing shown',
					tags: [],
					tech_skills: [{ id: 73, name: 'Another skill off the site', tags: OFF }]
				}
			],
			educations: [{ id: 1, name: 'A degree off the site', tags: OFF }],
			certificates: [{ id: 1, name: 'A certificate off the site', tags: OFF }],
			languages: [{ id: 1, name: 'English' }],
			references: [{ id: 1, text: 'What a referee said' }],
			highlights: [
				{ id: 1, text: 'A highlight', tags: [] },
				{ id: 2, text: 'A highlight off the site', tags: OFF }
			]
		};
	}

	test('keeps what the site shows', () => {
		const page = JSON.stringify(sitePageProfile(site(), null));
		for (const shown of [
			'Acme Corp',
			'Shipped the thing',
			'TypeScript',
			'Billing rewrite',
			'Postgres',
			'Open project',
			'Printed as it is',
			'Python',
			'English',
			'What a referee said',
			'A highlight'
		]) {
			expect(page).toContain(shown);
		}
	});

	test('carries no row the site leaves out', () => {
		const page = JSON.stringify(sitePageProfile(site(), null));
		expect(page).not.toContain('off the site');
		expect(page).not.toContain('nothing shown');
	});

	// The same rows in the same order. Compared by id, since a kept row's own
	// nested lists are shorter in the cut tree, which is the point.
	test('chooses the rows the layout would: its lists hold the same rows either way', () => {
		const whole = siteLists(site(), null);
		const cut = siteLists(sitePageProfile(site(), null), null);
		const ids = (list: Row[]) => list.map((row) => row.id);
		for (const list of [
			'work',
			'roleProjects',
			'sideProjects',
			'skillCategories',
			'educations',
			'certificates',
			'languages',
			'references',
			'highlights'
		] as const) {
			expect(ids(cut[list])).toEqual(ids(whole[list]));
		}
		expect(cut.skillCategories).toEqual(withoutTags(whole.skillCategories));
		expect(ids(cut.show(cut.work[0].work_experience_achievements, 'achievement'))).toEqual(
			ids(whole.show(whole.work[0].work_experience_achievements, 'achievement'))
		);
	});

	test('leaves the tree it was given alone', () => {
		const original = site();
		sitePageProfile(original, null);
		expect(original.work_experiences).toHaveLength(2);
		expect(original.highlights).toHaveLength(2);
	});
});
