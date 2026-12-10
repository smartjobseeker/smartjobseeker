/**
 * The complete profile prints every row the profile holds: the ones tagged off
 * every document, a role's projects that no document prints, and each list in
 * full. What it leaves out is only what is empty.
 */
import { describe, expect, it } from 'vitest';
import { completeProfileDocument } from './complete-profile';

// Untyped, so it can carry the tags a real tree does: the model reads none of them.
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
			// Off every document, and on this one.
			tags: ['!resume', '!cv'],
			work_experience_achievements: [
				{ description: 'Shipped the checkout.', tags: [] },
				{ description: 'Kept off the CV.', tags: ['!resume', '!cv'] },
				{ description: '   ', tags: [] }
			],
			work_experience_technologies: [{ name: 'Python' }, { name: 'Postgres' }],
			work_experience_projects: [
				{
					name: 'Checkout rewrite',
					project_role: 'Architect',
					start_date: '2020-01-01',
					end_date: '2020-06-30',
					description: 'Rebuilt the checkout.',
					outcome: 'Twice as fast.',
					repo_url: 'https://example.com/repo',
					work_experience_project_technologies: [{ name: 'Django' }]
				}
			]
		}
	],
	tech_skill_categories: [
		{ name: 'Backend', tech_skills: [{ name: 'Python' }, { name: 'Go' }] },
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
	certificates: [{ name: 'Cloud Practitioner', issuer: 'Example Cloud', date: '2021-05-01' }],
	languages: [{ name: 'English', proficiency: 'native' }],
	references: [{ author: 'Sam Lee', author_position: 'CTO', text: 'Great to work with.' }]
};

describe('completeProfileDocument', () => {
	const doc = completeProfileDocument(tree);
	const section = (key: string) => doc.sections.find((s) => s.key === key);

	it('prints rows tagged off every document', () => {
		const role = section('workExperience')!.entries[0];
		expect(role.title).toBe('Acme Corp | Austin, US (remote) | Lead Engineer | 03/2019 - Present');
		expect(role.paragraphs).toEqual([
			{ italic: true, text: 'Online retailer' },
			{ text: 'Led the platform team.' }
		]);
		expect(role.bullets.map((b) => b.text)).toEqual(['Shipped the checkout.', 'Kept off the CV.']);
		expect(role.facts).toEqual([{ label: 'Technologies', text: 'Python, Postgres' }]);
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
		expect(project.facts).toEqual([{ label: 'Technologies', text: 'Django' }]);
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
		expect(section('skills')!.entries[0].bullets).toEqual([
			{ label: 'Backend', text: 'Python | Go' }
		]);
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
			'Cloud Practitioner — Example Cloud, 2021'
		);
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
	});
});
