import { describe, expect, test } from 'vitest';
import { siteLists, type Row } from '../site-lists';
import {
	cardFallbacks,
	cardTitle,
	firstSentence,
	paragraphs,
	parseWorkSlug,
	workSlides,
	workSlug
} from './work-slides';

/** What a featured project holds once it is a slide, whichever list it came from. */

function slidesFor(profile: Row) {
	const lists = siteLists({ profile_versions: [], side_projects: [], ...profile }, null);
	return workSlides(lists.featured, lists.show, lists.work);
}

describe('workSlides', () => {
	test('a role project names its employer and keeps its paragraphs apart', () => {
		const [slide] = slidesFor({
			work_experiences: [
				{
					id: 1,
					name: 'NowCorp',
					logo_id: 'uuid-1',
					work_experience_projects: [
						{
							id: 10,
							name: 'Payments rewrite',
							featured: true,
							url: 'https://now.example',
							project_role: 'Lead',
							start_date: '2024-01-01',
							description: 'First part.\n\nSecond part.',
							outcome: 'Faster checkout.',
							work_experience_project_technologies: [
								{ id: 1, name: 'Django' },
								{ id: 2, name: 'Hidden', tags: ['!portfolio'] }
							]
						}
					]
				}
			]
		});

		expect(slide).toMatchObject({
			key: 'role-10',
			context: 'NowCorp',
			logo: '/assets/uuid-1',
			name: 'Payments rewrite',
			link: 'https://now.example',
			role: 'Lead',
			story: ['First part.', 'Second part.'],
			outcome: ['Faster checkout.'],
			points: [],
			// The site's own filter: a technology switched off the site stays off the slide.
			technologies: ['Django']
		});
		expect(slide.period).toContain('2024');
	});

	test('a featured role is titled by its position and told from its summary and achievements', () => {
		const [slide] = slidesFor({
			work_experiences: [
				{
					id: 3,
					name: 'ReviewCo',
					position: 'Code Reviewer',
					featured: true,
					logo_id: 'uuid-3',
					start_date: '2026-10-06',
					end_date: null,
					summary: 'Reviews code.\n\nFor model training.',
					work_experience_achievements: [
						{ id: 1, description: 'Graded the changes.' },
						{ id: 2, description: 'Kept off the site.', tags: ['!portfolio'] },
						{ id: 3, description: '  ' }
					],
					work_experience_technologies: [
						{ id: 1, name: 'Python' },
						{ id: 2, name: 'Hidden', tags: ['!portfolio'] }
					],
					work_experience_projects: [{ id: 30, name: 'Not featured' }]
				}
			]
		});

		expect(slide).toMatchObject({
			key: 'experience-3',
			context: 'ReviewCo',
			logo: '/assets/uuid-3',
			name: 'Code Reviewer',
			link: null,
			role: null,
			story: ['Reviews code.', 'For model training.'],
			outcome: [],
			// Read as the career reads them: what the site leaves out stays out.
			points: ['Graded the changes.'],
			technologies: ['Python']
		});
		expect(slide.period).toContain('2026');
	});

	test('a side project with public source says open source, links it and lists its highlights', () => {
		const [slide] = slidesFor({
			work_experiences: [],
			side_projects: [
				{
					id: 40,
					name: 'Side A',
					featured: true,
					repo_url: 'https://github.com/a/b',
					summary: 'A library.',
					side_project_achievements: [{ id: 1, description: '200 stars' }],
					side_project_technologies: []
				}
			]
		});

		expect(slide).toMatchObject({
			key: 'side-40',
			context: 'Open source',
			logo: null,
			link: 'https://github.com/a/b',
			story: ['A library.'],
			outcome: [],
			points: ['200 stars']
		});
	});

	// A side project had only a summary until 2026-12-18; now it has the whole
	// story and an outcome as a role's project does, and the summary is the CV's.
	test('a side project with a description tells that, with its outcome', () => {
		const [slide] = slidesFor({
			work_experiences: [],
			side_projects: [
				{
					id: 41,
					name: 'Side B',
					featured: true,
					summary: 'A chord trainer.',
					description: 'I wrote it to learn guitar.\n\nIt quizzes you on chords.',
					outcome: 'Two hundred people use it.',
					side_project_achievements: [],
					side_project_technologies: []
				}
			]
		});

		expect(slide).toMatchObject({
			story: ['I wrote it to learn guitar.', 'It quizzes you on chords.'],
			outcome: ['Two hundred people use it.'],
			// The card prints the summary over the story, and no result line
			// under it; the page keeps the result line.
			summary: 'A chord trainer.',
			result: 'Two hundred people use it.',
			cardResult: null
		});
	});

	test('a side project without public source says side project', () => {
		const [slide] = slidesFor({
			work_experiences: [],
			side_projects: [
				{
					id: 44,
					name: 'Side D',
					featured: true,
					url: 'https://example.com',
					repo_url: ' ',
					side_project_achievements: [],
					side_project_technologies: []
				}
			]
		});
		expect(slide.context).toBe('Side project');
	});

	test("a side project's slide shows its own logo, and never a screenshot as one", () => {
		const project = {
			name: 'Side B',
			featured: true,
			project_images: [{ rendition_id: 'uuid-shot' }],
			side_project_achievements: [],
			side_project_technologies: []
		};
		const [withLogo] = slidesFor({
			work_experiences: [],
			side_projects: [{ ...project, id: 41, logo_id: 'uuid-logo' }]
		});
		const [withScreenshotOnly] = slidesFor({
			work_experiences: [],
			side_projects: [{ ...project, id: 42 }]
		});

		expect(withLogo.logo).toBe('/assets/uuid-logo');
		expect(withScreenshotOnly.logo).toBeNull();
	});

	test("a project's screenshots reach its page in their order, the cover first", () => {
		const [slide] = slidesFor({
			work_experiences: [],
			side_projects: [
				{
					id: 43,
					name: 'Side C',
					featured: true,
					project_images: [{ rendition_id: 'uuid-cover' }, { rendition_id: 'uuid-second' }],
					side_project_achievements: [],
					side_project_technologies: []
				}
			]
		});

		expect(slide.images).toEqual(['/assets/uuid-cover', '/assets/uuid-second']);
	});
});

describe('card lines', () => {
	const role = (project: Row) => ({
		work_experiences: [
			{
				id: 1,
				name: 'NowCorp',
				work_experience_projects: [
					{
						id: 10,
						name: 'Payments rewrite (Django, Stripe)',
						featured: true,
						description: 'Rewrote the payments in 0.2 seconds. Then more.',
						outcome: 'Checkout got faster. And cheaper.',
						...project
					}
				]
			}
		]
	});

	test('without its own, a card takes the first sentence of the story and of the outcome', () => {
		const [slide] = slidesFor(role({}));
		expect(slide.summary).toBe('Rewrote the payments in 0.2 seconds.');
		expect(slide.result).toBe('Checkout got faster.');
		expect(slide.cardResult).toBe('Checkout got faster.');
	});

	test("a project's summary is printed whole, with no result line under it", () => {
		const summary =
			'A new payment flow. It replaced the old one.\n\nRefunds went from days to minutes.';
		const [slide] = slidesFor(role({ summary }));
		expect(slide.summary).toBe(
			'A new payment flow. It replaced the old one. Refunds went from days to minutes.'
		);
		expect(slide.result).toBe('Checkout got faster.');
		expect(slide.cardResult).toBeNull();
	});

	test('a card summary of their own brings the result line back, and their own result wins', () => {
		const [ownSummary] = slidesFor(
			role({ summary: 'A new payment flow. More.', featured_summary: 'Payments, redone.' })
		);
		expect(ownSummary.summary).toBe('Payments, redone.');
		expect(ownSummary.cardResult).toBe('Checkout got faster.');

		const [ownResult] = slidesFor(
			role({ summary: 'A new payment flow. More.', featured_result: 'Twice as fast.' })
		);
		expect(ownResult.summary).toBe('A new payment flow. More.');
		expect(ownResult.cardResult).toBe('Twice as fast.');
	});

	test("the editor's placeholders are what the card prints", () => {
		const project = {
			summary: 'A new payment flow. More.',
			description: 'Rewrote the payments.',
			outcome: 'Checkout got faster. And cheaper.'
		};
		expect(cardFallbacks(project)).toEqual({ summary: 'A new payment flow. More.', result: null });
		expect(cardFallbacks({ ...project, featured_summary: 'Payments, redone.' })).toEqual({
			summary: 'A new payment flow. More.',
			result: 'Checkout got faster.'
		});
		expect(
			cardFallbacks({ description: 'Rewrote it. Then more.' }, ['Two hundred users.'])
		).toEqual({ summary: 'Rewrote it.', result: 'Two hundred users.' });
	});

	test('its own lines win', () => {
		const [slide] = slidesFor(
			role({ featured_summary: ' A new payment flow. ', featured_result: 'Twice as fast.' })
		);
		expect(slide.summary).toBe('A new payment flow.');
		expect(slide.result).toBe('Twice as fast.');
	});

	test('a role with no outcome takes its first highlight as the result', () => {
		const [slide] = slidesFor({
			work_experiences: [
				{
					id: 3,
					name: 'Acme Corp',
					position: 'Reviewer',
					featured: true,
					summary: 'Reviews code.',
					work_experience_achievements: [{ id: 1, description: 'Graded 500 changes.' }]
				}
			]
		});
		expect(slide).toMatchObject({
			summary: 'Reviews code.',
			result: 'Graded 500 changes.',
			cardResult: 'Graded 500 changes.',
			slug: 'experience-3-acme-corp-reviewer'
		});
	});

	test('the address names the key, then the name; only the key is read back', () => {
		const [slide] = slidesFor(role({}));
		expect(slide.slug).toBe('role-10-payments-rewrite-django-stripe');
		expect(parseWorkSlug(slide.slug)).toBe('role-10');
		expect(parseWorkSlug('side-7')).toBe('side-7');
		expect(parseWorkSlug('role-10x')).toBeNull();
		expect(parseWorkSlug('admin-1')).toBeNull();
		expect(workSlug('side-7', 'Café ☕ Tools')).toBe('side-7-cafe-tools');
		expect(
			workSlug('role-1', 'Scaled the ticket shop to support up to 3,500 tickets per minute')
		).toBe('role-1-scaled-the-ticket-shop-to-support-up-to-3-500-tickets-per');
	});
});

describe('firstSentence', () => {
	test('ends at a full stop that ends a sentence', () => {
		expect(firstSentence('Runs at www.example.com daily. More.')).toBe(
			'Runs at www.example.com daily.'
		);
		expect(firstSentence('No full stop here')).toBe('No full stop here');
		expect(firstSentence('  ')).toBeNull();
		expect(firstSentence(undefined)).toBeNull();
	});
});

describe('cardTitle', () => {
	test('drops a closing stack in brackets, and nothing else', () => {
		expect(cardTitle('Created a ticket shop SPA (Lit / Web Components)')).toBe(
			'Created a ticket shop SPA'
		);
		expect(cardTitle('Built (and ran) a shop')).toBe('Built (and ran) a shop');
		expect(cardTitle('(Lit)')).toBe('(Lit)');
	});
});

describe('paragraphs', () => {
	test('splits on blank lines and drops the empty ones', () => {
		expect(paragraphs('a\n\n\n b \n\n')).toEqual(['a', 'b']);
		expect(paragraphs('one\nline')).toEqual(['one\nline']);
		expect(paragraphs(null)).toEqual([]);
	});
});
