/**
 * Browser E2E: a finished application is easy to find again. It has a tab that
 * says how many there are, and in the full list it sits under a heading of its
 * own, below what is still in play. One nobody has touched for a month has a tab
 * too, where several are closed at once and can be put back.
 *
 * Self-contained: it adds five applications and deletes them.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { sql } from './db';

/** The test user's seeded application, for the profile it is on. */
const APP_ID = 16;

describe('the tabs of the applications list', () => {
	const b = useBrowser();
	const made: number[] = [];
	let applying = 0;
	let rejected = 0;
	let accepted = 0;
	let quiet: number[] = [];

	const add = (status: string, daysAgo = 0) => {
		const id = Number(
			sql(`INSERT INTO applications (profile_id, status, date_created)
				SELECT profile_id, '${status}', now() - interval '${daysAgo} days' FROM applications WHERE id = ${APP_ID}
				RETURNING id`)[0][0]
		);
		made.push(id);
		return id;
	};
	const card = (id: number) => b.page.locator(`[data-app-id="${id}"]`);
	const top = async (selector: string) =>
		(await b.page.locator(selector).first().boundingBox())?.y ?? NaN;

	beforeAll(async () => {
		applying = add('applying');
		rejected = add('rejected');
		accepted = add('accepted');
		quiet = [add('applying', 60), add('applying', 90)];
		await loginViaUI(b.page);
	});

	afterAll(() => {
		if (made.length) sql(`DELETE FROM applications WHERE id IN (${made.join(', ')})`);
	});

	it('puts the finished ones under a heading below the rest', async () => {
		await b.page.goto('/applications/active', { waitUntil: 'networkidle' });
		const heading = await top('main h2:text-is("Finished")');
		expect(await top(`[data-app-id="${applying}"]`)).toBeLessThan(heading);
		expect(await top(`[data-app-id="${rejected}"]`)).toBeGreaterThan(heading);
		expect(await top(`[data-app-id="${accepted}"]`)).toBeGreaterThan(heading);
	});

	it('opens them from the Finished tab, which says how many there are', async () => {
		await b.page.goto('/applications/active?group=active', { waitUntil: 'networkidle' });
		expect(await card(rejected).count()).toBe(0);

		const tab = b.page.locator('main').getByRole('link', { name: /^Finished/ });
		const count = Number((await tab.innerText()).match(/\d+/)?.[0]);
		expect(count).toBeGreaterThanOrEqual(2);
		await tab.click();
		await b.page.waitForURL(/group=finished/);
		await card(rejected).waitFor();
		expect(await b.page.locator('[data-app-id]').count()).toBe(count);
		expect(await card(applying).count()).toBe(0);
	});

	it('closes several at once from Gone quiet, and puts them back', async () => {
		const page = b.page;
		const statuses = () =>
			sql(`SELECT status FROM applications WHERE id IN (${quiet.join(', ')})`).map(([v]) => v);

		await page.goto('/applications/active?group=active', { waitUntil: 'networkidle' });
		expect(await card(applying).count()).toBe(1);
		for (const id of quiet) expect(await card(id).count()).toBe(0);

		await page.goto('/applications/active?group=quiet', { waitUntil: 'networkidle' });
		expect(await card(applying).count()).toBe(0);
		const close = page.getByRole('button', { name: 'Discontinued', exact: true });
		expect(await close.isDisabled()).toBe(true);
		for (const id of quiet) await page.locator(`input[name="id"][value="${id}"]`).check();
		await close.click();
		await page.getByText('2 applications closed as Discontinued.').waitFor();
		expect(statuses()).toEqual(['withdrawn', 'withdrawn']);
		for (const id of quiet) await card(id).waitFor({ state: 'detached' });

		await page.getByRole('button', { name: 'Undo' }).click();
		// Back on this tab, not on Active: putting it back is not working on it.
		for (const id of quiet) await card(id).waitFor();
		expect(statuses()).toEqual(['applying', 'applying']);
	});

	it('discontinues one from its menu, puts it back, and deletes it', async () => {
		const page = b.page;
		const id = add('applying');
		const status = () => sql(`SELECT status FROM applications WHERE id = ${id}`).map(([v]) => v);
		const menu = page.locator(`[data-dropdown="menu-${id}"]`);
		await page.goto('/applications/active?group=active', { waitUntil: 'networkidle' });

		await menu.getByRole('button').first().click();
		await menu.getByRole('button', { name: 'Discontinue' }).click();
		await page.getByText('1 application closed as Discontinued.').waitFor();
		await card(id).waitFor({ state: 'detached' });
		expect(status()).toEqual(['withdrawn']);
		await page.getByRole('button', { name: 'Undo' }).click();
		await card(id).waitFor();
		expect(status()).toEqual(['applying']);

		await menu.getByRole('button').first().click();
		await menu.getByRole('button', { name: 'Delete…' }).click();
		const dialog = page.getByRole('dialog');
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		await dialog.waitFor({ state: 'detached' });
		expect(status()).toEqual(['applying']);

		await menu.getByRole('button').first().click();
		await menu.getByRole('button', { name: 'Delete…' }).click();
		await dialog.getByRole('button', { name: 'Delete' }).click();
		await card(id).waitFor({ state: 'detached' });
		expect(status()).toEqual([]);
		expect(new URL(page.url()).searchParams.get('group')).toBe('active');
	});

	it('stays on the open tab after a snooze', async () => {
		const page = b.page;
		await page.goto('/applications/active?group=active', { waitUntil: 'networkidle' });
		const menu = page.locator(`[data-dropdown="menu-${applying}"]`);
		await menu.getByRole('button').first().click();
		await menu.getByRole('button', { name: 'Snooze', exact: true }).click();
		await menu.getByRole('button', { name: '1 week' }).click();
		await card(applying).waitFor({ state: 'detached' });
		expect(new URL(page.url()).searchParams.get('group')).toBe('active');
	});
});
