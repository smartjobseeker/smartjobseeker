/**
 * The complete profile prints every row the profile holds: the ones tagged off
 * every document, a role's projects that no document prints, and each list in
 * full. What it leaves out is only what is empty. What the applicant keeps off
 * the resume and the CV prints under a heading of its own, and a skill prints
 * with its level and years.
 */
import { describe, expect, it } from 'vitest';
import { completeProfileDocument } from './complete-profile';

const OFF_DOCUMENTS = ['!resume', '!cv'];

const tree = {
	name: 'Alex Morgan',
	title: 'Software Engineer',
	subtitle: 'Building web platforms',
	summary: 'Ten years of web work.',
	email_address: 'alex@example.com',
	phone_number: '+1 555 0100',
	location: 'Austin, US',
	personal_website: 'javascript:alert(1)',
	github_profile: 'https://github.com/alex-example',
	work_experiences: [
		{
			name: 'Acme Corp',
			location: 'Austin, US',
			work_mode: 'remote',
			position: 'Lead Engineer',
			start_date: '2019-03-01',
			end_date: null,
			description: 'Online retailer',
			summary: 'Led the platform team.',
			// On the CV alone: still a row the applicant prints.
			tags: ['cv'],
			work_experience_achievements: [
				{ description: 'Shipped the checkout.', tags: [] },
				{ description: 'Kept off the CV.', tags: OFF_DOCUMENTS },
				{ description: '   ', tags: [] }
			],
			work_experience_technologies: [
				{ name: 'Python' },
				{ name: 'Ansible', tags: [...OFF_DOCUMENTS, '!portfolio'] },
				// Off one version only, which is not off the documents.
				{ name: 'Postgres', tags: ['!senior'] }
			],
			work_experience_projects: [
				{
					name: 'Checkout rewrite',
					project_role: 'Architect',
					start_date: '2020-01-01',
					end_date: '2020-06-30',
					description: 'Rebuilt the checkout.',
					outcome: 'Twice as fast.',
					repo_url: 'https://example.com/repo',
					work_experience_project_technologies: [
						{ name: 'Django' },
						{ name: 'Celery', tags: OFF_DOCUMENTS }
					]
				}
			]
		},
		{
			name: 'Example Studio',
			position: 'Intern',
			start_date: '2009-02-01',
			end_date: '2009-07-31',
			// Off every document, and on this one.
			tags: OFF_DOCUMENTS,
			work_experience_achievements: [
				{ description: 'Fixed bugs.', tags: [] },
				{ description: 'Wrote a forum.', tags: OFF_DOCUMENTS }
			],
			work_experience_technologies: [{ name: 'PHP' }, { name: 'jQuery', tags: OFF_DOCUMENTS }],
			work_experience_projects: []
		}
	],
	tech_skill_categories: [
		{
			name: 'Backend',
			tech_skills: [
				{ name: 'Python', level: 'expert', years_experience: 12 },
				{ name: 'Go' },
				{ name: 'Terraform', level: 'beginner', years_experience: 1, tags: OFF_DOCUMENTS },
				{ name: 'Rust', level: 'intermediate', years_experience: null }
			]
		},
		{ name: 'Tools', tags: OFF_DOCUMENTS, tech_skills: [{ name: 'tmux', level: 'expert' }] },
		{ name: 'Empty', tech_skills: [] }
	],
	side_projects: [],
	educations: [
		{
			area: 'Computer Science',
			study_type: 'BSc',
			institution: 'Example University',
			location: 'Austin',
			graduation_year: 2012
		}
	],
	certificates: [
		{ name: 'Cloud Practitioner', issuer: 'Example Cloud', date: '2021-05-01' },
		{ name: 'Typing Diploma', date: '2001-06-01', tags: OFF_DOCUMENTS }
	],
	languages: [{ name: 'English', proficiency: 'native' }],
	references: [{ author: 'Sam Lee', author_position: 'CTO', text: 'Great to work with.' }]
};

describe('completeProfileDocument', () => {
	const doc = completeProfileDocument(tree);
	const section = (key: string) => doc.sections.find((s) => s.key === key);

	it('prints a role, with what the applicant keeps off the documents set apart', () => {
		const role = section('workExperience')!.entries[0];
		expect(role.title).toBe('Acme Corp | Austin, US (remote) | Lead Engineer | 03/2019 - Present');
		expect(role.paragraphs).toEqual([
			{ italic: true, text: 'Online retailer' },
			{ text: 'Led the platform team.' }
		]);
		expect(role.bullets.map((b) => b.text)).toEqual(['Shipped the checkout.']);
		expect(role.heldBackBullets.map((b) => b.text)).toEqual(['Kept off the CV.']);
		expect(role.facts).toEqual([
			{ label: 'Technologies', text: 'Python, Postgres' },
			{ label: 'Also worked with', text: 'Ansible' }
		]);
		expect(doc.heldBackHeading).toBe('Not on my standard CV');
	});

	it('prints a role tagged off every document after the others, whole', () => {
		const work = section('workExperience')!;
		expect(work.entries).toHaveLength(1);
		const [role] = work.heldBackEntries;
		expect(role.title).toBe('Example Studio | Intern | 02/2009 - 07/2009');
		// Nothing inside it is set apart a second time.
		expect(role.bullets.map((b) => b.text)).toEqual(['Fixed bugs.', 'Wrote a forum.']);
		expect(role.heldBackBullets).toEqual([]);
		expect(role.facts).toEqual([{ label: 'Technologies', text: 'PHP, jQuery' }]);
	});

	it('keeps a section whose every entry is off the documents', () => {
		const only = completeProfileDocument({
			certificates: [{ name: 'Typing Diploma', tags: OFF_DOCUMENTS }]
		});
		expect(only.sections.map((s) => s.key)).toEqual(['certificates']);
		expect(only.sections[0].entries).toEqual([]);
		expect(only.sections[0].heldBackEntries[0].title).toBe('Typing Diploma');
	});

	it("prints a role's projects, which no resume or CV does", () => {
		const [project] = section('workExperience')!.entries[0].projects;
		expect(project.title).toBe('Checkout rewrite | Architect | 01/2020 - 06/2020');
		expect(project.paragraphs).toEqual([
			{ text: 'Rebuilt the checkout.' },
			{ label: 'Outcome', text: 'Twice as fast.' }
		]);
		expect(project.links).toEqual([
			{ label: 'Repository', text: 'https://example.com/repo', href: 'https://example.com/repo' }
		]);
		// No document prints a project, so none of its stack is off one.
		expect(project.facts).toEqual([{ label: 'Technologies', text: 'Django, Celery' }]);
	});

	it("prints a project's repository only when it is not its website", () => {
		const links = (url: string | null, repo_url: string | null) =>
			completeProfileDocument({
				...tree,
				side_projects: [{ name: 'Tool', url, repo_url }]
			}).sections.find((s) => s.key === 'sideProjects')!.entries[0].links;

		expect(links('https://github.com/alex/tool', 'http://www.github.com/alex/tool/')).toEqual([
			{
				label: 'Website',
				text: 'https://github.com/alex/tool',
				href: 'https://github.com/alex/tool'
			}
		]);
		expect(
			links('https://tool.example.com', 'https://github.com/alex/tool').map((l) => l.label)
		).toEqual(['Website', 'Repository']);
		expect(links(null, 'https://github.com/alex/tool').map((l) => l.label)).toEqual(['Repository']);
	});

	it('prints each line of a text as a paragraph of its own', () => {
		const role = tree.work_experiences[0];
		const project = role.work_experience_projects[0];
		const lined = completeProfileDocument({
			...tree,
			summary: 'Ten years of web work.\n\nMostly backend.',
			work_experiences: [
				{
					...role,
					work_experience_projects: [
						{
							...project,
							description: 'Rebuilt the checkout.\n\nThen the cart. \r\n',
							outcome: 'Twice as fast.\nHalf the bugs.'
						}
					]
				}
			]
		});
		const at = (key: string) => lined.sections.find((s) => s.key === key)!;
		expect(at('summary').entries[0].paragraphs).toEqual([
			{ text: 'Ten years of web work.' },
			{ text: 'Mostly backend.' }
		]);
		expect(at('workExperience').entries[0].projects[0].paragraphs).toEqual([
			{ text: 'Rebuilt the checkout.' },
			{ text: 'Then the cart.' },
			{ label: 'Outcome', text: 'Twice as fast.' },
			{ text: 'Half the bugs.' }
		]);
	});

	it('leaves out empty sections and empty skill groups', () => {
		expect(section('sideProjects')).toBeUndefined();
		expect(section('nationality')).toBeUndefined();
		expect(section('skills')!.entries.flatMap((e) => e.bullets.map((b) => b.label))).toEqual([
			'Backend',
			'Backend',
			'Tools'
		]);
	});

	it('prints a skill with its level and years, and the ones off the documents apart', () => {
		const [shown, held] = section('skills')!.entries;
		expect(shown.title).toBe('');
		expect(shown.bullets).toEqual([
			{ label: 'Backend', text: 'Python (expert, 12 yrs) | Go | Rust (intermediate)' }
		]);
		expect(held.title).toBe('Also worked with');
		expect(held.bullets).toEqual([
			{ label: 'Backend', text: 'Terraform (beginner, 1 yr)' },
			// A category off the documents takes its skills with it.
			{ label: 'Tools', text: 'tmux (expert)' }
		]);

		const nl = completeProfileDocument(tree, 'nl').sections.find((s) => s.key === 'skills')!;
		expect(nl.entries[0].bullets[0].text).toBe('Python (expert, 12 jaar) | Go | Rust (gemiddeld)');
		expect(nl.entries[1].title).toBe('Ook mee gewerkt');
	});

	it('links only what can be a link', () => {
		const website = doc.contact.find((c) => c.label === 'Website');
		expect(website).toEqual({ label: 'Website', text: 'javascript:alert(1)', href: undefined });
		expect(doc.contact.find((c) => c.label === 'Email')?.href).toBe('mailto:alex@example.com');
		expect(doc.contact.find((c) => c.label === 'Phone')?.href).toBe('tel:+15550100');
	});

	it('prints education, certificates, languages and references', () => {
		expect(section('education')!.entries[0].title).toBe(
			'Computer Science, BSc, Graduation Year 2012 | Example University, Austin'
		);
		expect(section('certificates')!.entries[0].title).toBe(
			'Cloud Practitioner, Example Cloud, 2021'
		);
		expect(section('certificates')!.heldBackEntries.map((e) => e.title)).toEqual([
			'Typing Diploma, 2001'
		]);
		expect(section('languages')!.entries[0].facts).toEqual([{ label: 'English', text: 'Native' }]);
		expect(section('references')!.entries[0].paragraphs[0]).toEqual({
			text: '"Great to work with."',
			italic: true
		});
	});

	it('words its own labels in the document language', () => {
		const nl = completeProfileDocument(tree, 'nl');
		expect(nl.projectsHeading).toBe('Projecten');
		expect(nl.sections.find((s) => s.key === 'workExperience')!.heading).toBe('Werkervaring');
		expect(nl.sections[1].entries[0].projects[0].paragraphs[1].label).toBe('Resultaat');
		expect(nl.heldBackHeading).toBe('Niet op mijn standaard-cv');
	});
});
