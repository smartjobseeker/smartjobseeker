/**
 * Browser E2E: a role's page is divided into tabs, and nothing typed on one is
 * lost by leaving for another.
 *
 * Each tab is a route, so leaving Details destroys its editor. A field typed
 * into and left at once, inside its auto-save debounce, has to be saved on the
 * way out and shown again on the way back, from a load that read it after the
 * save rather than before. Only a browser sees the order those happen in.
 *
 * Also checks that a project's back link lands on the role's Projects tab, and
 * that the tab counts what is behind it.
 *
 * Self-contained: it puts back the headline it changed and deletes the project
 * it adds.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { sql } from './db';

const PROJECT = 'Role tabs e2e probe project';
const HEADLINE =
	'e.g. Led the development of a ticketing platform with 10,000+ monthly active users';

describe("a role's tabs", () => {
	const b = useBrowser();
	const errors: string[] = [];
	let roleId = 0;
	let original: string | null = null;

	beforeAll(async () => {
		b.page.on('pageerror', (e) => errors.push(e.message));
		await loginViaUI(b.page);
	});

	afterAll(() => {
		if (!roleId) return;
		const value = original === null ? 'NULL' : `'${original.replaceAll("'", "''")}'`;
		sql(`UPDATE work_experiences SET headline = ${value} WHERE id = ${roleId}`);
	});

	it('keeps a field typed just before leaving Details', async () => {
		const page = b.page;

		await page.goto('/profile/work-experience');
		await page.waitForLoadState('networkidle');
		await page.locator('a[href^="/profile/work-experience/"]').first().click();
		await page.waitForURL(/\/profile\/work-experience\/\d+$/);
		await page.waitForLoadState('networkidle');
		roleId = Number(new URL(page.url()).pathname.split('/').pop());

		for (const tab of ['Details', 'Projects', 'Materials', 'Stories', 'Where it shows']) {
			expect(await page.getByRole('link', { name: new RegExp(`^${tab}`) }).count()).toBe(1);
		}

		const headline = page.getByPlaceholder(HEADLINE);
		original = (await headline.inputValue()) || null;
		const typed = `Role tabs probe ${Date.now()}`;
		// A click first: the form saves only after a pointer or key event, so a
		// restored or autofilled value is not written back (armOnInteraction).
		await headline.click();
		await headline.fill(typed);
		// Straight to another tab, inside the debounce.
		await page.getByRole('link', { name: /^Stories/ }).click();
		await page.waitForURL(`**/work-experience/${roleId}/stories`);
		await page.getByRole('link', { name: 'Details' }).click();
		await page.waitForURL((u) => u.pathname.endsWith(`/work-experience/${roleId}`));

		await expect.poll(() => headline.inputValue(), { timeout: 10000 }).toBe(typed);
		await page.reload();
		await expect.poll(() => headline.inputValue(), { timeout: 10000 }).toBe(typed);
		expect(errors).toEqual([]);
	});

	it("counts a role's projects, and goes back from one to the Projects tab", async () => {
		const page = b.page;
		const project = sql(
			`INSERT INTO work_experience_projects (work_experience_id, name, sort)
			 VALUES (${roleId}, '${PROJECT}', 999) RETURNING id`
		)[0][0];

		try {
			await page.goto(`/profile/work-experience/${roleId}/projects/${project}`);
			await page.waitForLoadState('networkidle');
			// One tab bar: the project's own, without the role's above it.
			expect(await page.getByRole('link', { name: /^Projects/ }).count()).toBe(0);

			await page.locator(`a[href$="/projects#project-${project}"]`).click();
			// The URL carries the row's anchor, so match the path alone.
			await page.waitForURL((u) => u.pathname.endsWith(`/work-experience/${roleId}/projects`));
			await page.getByText(PROJECT).waitFor();
			const count = Number(
				sql(
					`SELECT count(*) FROM work_experience_projects WHERE work_experience_id = ${roleId}`
				)[0][0]
			);
			const tab = page.getByRole('link', { name: /^Projects/ });
			expect(await tab.textContent()).toContain(String(count));
			expect(errors).toEqual([]);
		} finally {
			sql(`DELETE FROM work_experience_projects WHERE id = ${Number(project)}`);
		}
	});
});
