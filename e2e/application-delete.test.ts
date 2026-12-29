/**
 * Browser E2E: an application is deleted from the top of any of its tabs, with
 * a short confirm, and one Start Application just made offers it at once.
 *
 * Self-contained: it adds its own applications and removes what is left.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { sql } from './db';

/** The test user's seeded application, for the profile it is on. */
const APP_ID = 16;

describe('deleting an application', () => {
	const b = useBrowser();
	const made: number[] = [];

	const add = () => {
		const id = Number(
			sql(`INSERT INTO applications (profile_id, status, date_created)
				SELECT profile_id, 'applying', now() FROM applications WHERE id = ${APP_ID}
				RETURNING id`)[0][0]
		);
		made.push(id);
		return id;
	};
	const exists = (id: number) => sql(`SELECT id FROM applications WHERE id = ${id}`).length > 0;
	const dialog = () => b.page.getByRole('dialog');

	beforeAll(async () => {
		await loginViaUI(b.page);
	});

	afterAll(() => {
		if (made.length) sql(`DELETE FROM applications WHERE id IN (${made.join(', ')})`);
	});

	it('deletes from the header of another tab, saying an empty one loses nothing', async () => {
		const id = add();
		await b.page.goto(`/applications/${id}/texts`, { waitUntil: 'networkidle' });
		await b.page.getByRole('button', { name: 'Delete', exact: true }).click();

		await expect.poll(() => dialog().innerText()).toContain('Nothing has been added to it yet.');
		await dialog().getByRole('button', { name: 'Delete', exact: true }).click();

		await b.page.waitForURL((u) => u.pathname === '/applications/active');
		expect(exists(id)).toBe(false);
	});

	it('warns what goes with one that holds something, and Cancel keeps it', async () => {
		const id = add();
		sql(`INSERT INTO application_records (application_id, title, content, date_created)
			VALUES (${id}, 'Call', 'They called back.', now())`);
		await b.page.goto(`/applications/${id}`, { waitUntil: 'networkidle' });
		await b.page.getByRole('button', { name: 'Delete', exact: true }).click();

		await expect.poll(() => dialog().innerText()).toContain("can't be undone");
		await dialog().getByRole('button', { name: 'Cancel' }).click();
		expect(await dialog().count()).toBe(0);
		expect(exists(id)).toBe(true);
	});

	it('offers to delete one just started, once', async () => {
		const id = add();
		await b.page.goto(`/applications/${id}?started`, { waitUntil: 'networkidle' });
		await b.page.getByText("Application started. Didn't mean to?").waitFor();
		// The flag is read once: a reload doesn't bring the notice back.
		await b.page.waitForURL((u) => !u.searchParams.has('started'));

		await b.page.getByRole('button', { name: 'Delete it' }).click();
		await dialog().getByRole('button', { name: 'Delete', exact: true }).click();
		await b.page.waitForURL((u) => u.pathname === '/applications/active');
		expect(exists(id)).toBe(false);
	});
});
