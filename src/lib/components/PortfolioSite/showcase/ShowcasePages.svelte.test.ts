import { describe, expect, test, vi } from 'vitest';
import { render } from '@testing-library/svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/p/alex/portfolio') } }));

import ShowcaseSite from './ShowcaseSite.svelte';
import type { PortfolioPage } from '#lib/portfolio-themes.ts';

// jsdom has no matchMedia, which the layout reads on mount.
vi.stubGlobal('matchMedia', () => ({
	matches: false,
	addEventListener: () => {},
	removeEventListener: () => {}
}));

/**
 * A showcase with a private CV page draws two pages from one layout: the
 * public one keeps the introduction, the quotes and Selected work, the CV page
 * the career. Which data each page carries is portfolio-pages.test.ts; this
 * checks what each draws, and the menu between them.
 */

function site(
	page: PortfolioPage,
	hrefs: { homeHref?: string; cvHref?: string } = {},
	extra: Record<string, unknown> = {},
	project: Record<string, unknown> = {}
) {
	const profile = {
		name: 'Alex Morgan',
		slug: 'alex',
		title: 'Engineer',
		about_me_text: 'About me.',
		summary: 'A CV summary.',
		profile_versions: [],
		highlights: [],
		references: [{ id: 5, author: 'Sam', text: 'Great to work with.' }],
		work_experiences: [
			{
				id: 1,
				name: 'NowCorp',
				position: 'Lead',
				start_date: '2024-01-01',
				work_experience_achievements: [{ id: 100, description: 'Cut costs 40%' }],
				work_experience_technologies: [],
				work_experience_projects: [
					{
						id: 10,
						name: 'Payments rewrite',
						description: 'Rewrote the payments.',
						outcome: 'Checkout got faster.',
						featured: true,
						work_experience_project_technologies: [],
						...project
					},
					{ id: 11, name: 'Admin cleanup', description: 'Tidied the admin.' }
				]
			}
		],
		side_projects: [],
		email_address: null,
		phone_number: null
	};
	const theme = {
		id: 1,
		name: 'S',
		slug: 's',
		config: { layout: 'showcase' as const, privateCv: true }
	};
	return render(ShowcaseSite, {
		props: {
			profile,
			theme,
			contact: { available: false, siteKey: null },
			page,
			...hrefs,
			...extra
		}
	}).container;
}

const headings = (c: HTMLElement) =>
	[...c.querySelectorAll('h2')].map((h) => h.textContent?.trim());

describe('ShowcaseSite pages', () => {
	test('the public page: the introduction, Selected work and the quotes, and no career', () => {
		const c = site('home');
		expect(headings(c)).toEqual(['About me', 'Selected Work', 'What People Say']);
		expect(c.querySelector('#pf-name')?.textContent).toBe('Alex Morgan');
		expect(c.textContent).not.toContain('Cut costs 40%');
		expect(c.textContent).not.toContain('Admin cleanup');
	});

	test('the CV page: its own header and the whole career, the featured project in full', () => {
		const c = site('cv');
		expect(c.querySelector('.cv-head')?.textContent).toContain('Full CV');
		expect(headings(c)).toEqual(['Summary', 'Professional Experience', 'Projects']);
		expect(c.textContent).toContain('Cut costs 40%');
		// In full in its own section, the rest a line each.
		const projects = [...c.querySelectorAll('article')].find((a) =>
			a.querySelector('h2')?.textContent?.includes('Projects')
		);
		expect(projects?.textContent).toContain('Checkout got faster.');
		expect(projects?.querySelector('details summary')?.textContent).toContain('Admin cleanup');
		expect(c.querySelector('.work-band')).toBeNull();
		expect(c.textContent).not.toContain('About me.');
	});

	test('no menu, and no word of the CV page, for a visitor who may open only one page', () => {
		const c = site('home');
		expect(c.querySelector('nav')).toBeNull();
		expect(c.querySelector('a.all-work')).toBeNull();
	});

	test('a menu between the two for a visitor who may open both', () => {
		const c = site('home', { homeHref: '/p/alex/portfolio', cvHref: '/p/alex/portfolio/cv' });
		const links = [...c.querySelectorAll<HTMLAnchorElement>('nav a')];
		expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
			['Home', '/p/alex/portfolio'],
			['Full CV', '/p/alex/portfolio/cv']
		]);
		expect(links[0].getAttribute('aria-current')).toBe('page');
		// And from under Selected work, where a reader looks for more.
		expect(c.querySelector('.work-band a.all-work')?.getAttribute('href')).toBe(
			'/p/alex/portfolio/cv'
		);
	});

	test('the one-page site draws everything, and no menu', () => {
		const c = site('site', { homeHref: '/h', cvHref: '/c' });
		expect(headings(c)).toContain('Selected Work');
		expect(headings(c)).toContain('Professional Experience');
		expect(c.querySelector('nav')).toBeNull();
	});
});

describe('Selected work cards', () => {
	test("a card per featured work, its title the link to the work's own page", () => {
		const c = site('home', {}, { workQuery: '?t=abc' });
		const cards = c.querySelectorAll('.work-card');
		expect(cards).toHaveLength(1);
		const link = cards[0].querySelector<HTMLAnchorElement>('h3 a');
		expect(link?.textContent).toBe('Payments rewrite');
		expect(link?.getAttribute('href')).toBe(
			'/p/alex/portfolio/work/role-10-payments-rewrite?t=abc'
		);
	});

	test('without its own lines, a card takes the first sentence of the story and the outcome', () => {
		const c = site('home', {}, {}, { description: 'Rewrote the payments. All of them.' });
		expect(c.querySelector('.card-summary')?.textContent).toBe('Rewrote the payments.');
		expect(c.querySelector('.card-result')?.textContent).toBe('Checkout got faster.');
	});

	test('the lines written for the card win over the story', () => {
		const c = site(
			'home',
			{},
			{},
			{ featured_summary: 'A new payment flow.', featured_result: 'Checkout 2x faster.' }
		);
		expect(c.querySelector('.card-summary')?.textContent).toBe('A new payment flow.');
		expect(c.querySelector('.card-result')?.textContent).toBe('Checkout 2x faster.');
	});
});

describe("A featured work's own page", () => {
	const work = {
		key: 'role-10',
		context: 'NowCorp',
		logo: null,
		name: 'Payments rewrite',
		link: null,
		role: null,
		period: 'Jan 2024 - Present',
		story: ['Rewrote the payments.', 'Then the refunds.'],
		outcome: ['Checkout got faster.'],
		points: [],
		images: [] as string[],
		technologies: ['Python'],
		summary: 'Rewrote the payments.',
		result: 'Checkout got faster.',
		cardResult: 'Checkout got faster.',
		slug: 'role-10-payments-rewrite'
	};

	test('prints the whole story in the frame, instead of the sections', () => {
		const c = site('home', {}, { work, backHref: '/p/alex/portfolio#pf-featured' });
		expect(c.querySelector('h1')?.textContent).toBe('Payments rewrite');
		expect(c.textContent).toContain('Then the refunds.');
		expect(c.textContent).toContain('Outcome');
		expect(headings(c)).not.toContain('About me');
		expect(c.querySelector('.work-band')).toBeNull();
		expect(c.querySelector('a.work-back')?.getAttribute('href')).toBe(
			'/p/alex/portfolio#pf-featured'
		);
		expect(c.querySelector('.work-cover')).toBeNull();
	});

	test('shows the cover above the story and the other screenshots after it', () => {
		const c = site(
			'home',
			{},
			{ work: { ...work, images: ['/assets/a', '/assets/b', '/assets/c'] }, backHref: null }
		);
		expect(c.querySelector('.work-cover img')?.getAttribute('src')).toBe('/assets/a');
		const rest = [...c.querySelectorAll('.work-shots img')].map((img) => img.getAttribute('src'));
		expect(rest).toEqual(['/assets/b', '/assets/c']);
	});
});
