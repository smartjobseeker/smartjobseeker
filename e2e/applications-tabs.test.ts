/**
 * Browser E2E: a finished application is easy to find again. It has a tab that
 * says how many there are, and in the full list it sits under a heading of its
 * own, below what is still in play.
 *
 * Self-contained: it adds three applications and deletes them.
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

	const add = (status: string) => {
		const id = Number(
			sql(`INSERT INTO applications (profile_id, status, date_created)
				SELECT profile_id, '${status}', now() FROM applications WHERE id = ${APP_ID}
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
});
