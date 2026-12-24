/**
 * Browser E2E — each tab of the job list brings back the filters picked in it,
 * and the Jobs link opens the tab used last.
 *
 * What is remembered lives in the browser, and is written by the list page and
 * read by the sidebar, whose effects run in no order worth relying on. The unit
 * test covers the store; only a real page load shows that opening the list does
 * not wipe what it is about to be asked for.
 *
 * Self-contained: it changes nothing but its own browser context's storage.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'patchright';
import { loginViaUI, useBrowser } from './browser';

const query = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);

async function open(page: Page, path: string) {
	await page.goto(path);
	await page.waitForLoadState('networkidle');
}

/** The sidebar's own link, clicked: what someone coming back to the list does. */
async function clickJobsLink(page: Page) {
	const link = page.locator('aside nav').getByRole('link', { name: 'Jobs', exact: true }).first();
	// The Job Search section is folded on pages outside it.
	if (!(await link.isVisible())) {
		await page.getByRole('button', { name: 'Job Search' }).first().click();
	}
	await link.click();
	await page.waitForURL((u) => u.pathname === '/jobs');
	await page.waitForLoadState('networkidle');
}

describe('the job list remembers its filters', () => {
	const b = useBrowser();

	beforeAll(async () => {
		await loginViaUI(b.page);
	});

	it('brings them back from the Jobs link, also after a reload', async () => {
		const page = b.page;
		await open(page, '/jobs?sort=top');
		await page.getByRole('button', { name: 'Work location' }).click();
		await page.getByRole('button', { name: 'Remote', exact: true }).click();
		await page.waitForURL(/workLocation=remote/);

		// A full load of another page, so only storage can carry them.
		await open(page, '/home');
		await clickJobsLink(page);
		expect(query(page)).toEqual({ sort: 'top', workLocation: 'remote' });

		// And a full load of the list itself must not wipe them.
		await page.reload();
		await page.waitForLoadState('networkidle');
		await open(page, '/home');
		await clickJobsLink(page);
		expect(query(page)).toEqual({ sort: 'top', workLocation: 'remote' });
	});

	it('gives each tab its own filters', async () => {
		const page = b.page;
		const tab = (name: string) => page.locator('main').getByRole('link', { name, exact: true });
		await open(page, '/jobs?sort=top&workLocation=remote');

		await tab('Saved').click();
		await page.waitForURL(/status=saved/);
		expect(query(page)).toEqual({ status: 'saved' });

		await tab('All').click();
		await page.waitForURL((u) => !u.search);
		await page.getByRole('button', { name: 'Work location' }).click();
		await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
		await page.waitForURL(/workLocation=hybrid/);

		await tab('Top matches').click();
		await page.waitForURL(/sort=top/);
		expect(query(page)).toEqual({ sort: 'top', workLocation: 'remote' });
		await tab('All').click();
		await page.waitForURL(/workLocation=hybrid/);
		expect(query(page)).toEqual({ workLocation: 'hybrid' });
	});

	it('opens a link with its own filters as written, and keeps the picked ones', async () => {
		const page = b.page;
		await open(page, '/jobs?minScore=70&pay=below');
		expect(query(page)).toEqual({ minScore: '70', pay: 'below' });
		await open(page, '/home');
		await clickJobsLink(page);
		expect(query(page)).toEqual({ workLocation: 'hybrid' });
	});

	it('goes back to the remembered list from Add jobs', async () => {
		const page = b.page;
		await open(page, '/jobs/import/add');
		await page.getByRole('link', { name: 'Cancel' }).click();
		await page.waitForURL((u) => u.pathname === '/jobs');
		expect(query(page)).toEqual({ workLocation: 'hybrid' });
	});

	it('clears them from an empty list, and does not bring back a search', async () => {
		const page = b.page;
		await open(page, '/jobs?workLocation=hybrid&q=zzz-no-such-job');
		// One in the filter bar, one in the empty state.
		const clear = page.getByRole('button', { name: 'Clear filters' });
		await expect.poll(() => clear.count()).toBe(2);
		await open(page, '/home');
		await clickJobsLink(page);
		expect(query(page)).toEqual({ workLocation: 'hybrid' });

		await open(page, '/jobs?workLocation=hybrid&q=zzz-no-such-job');
		await clear.last().click();
		await page.waitForURL((u) => u.pathname === '/jobs' && u.search.length <= 1);
		await open(page, '/home');
		await clickJobsLink(page);
		expect(query(page)).toEqual({});
	});
});
