/**
 * Browser E2E: a role's related links.
 *
 * A link added on a role's page is saved with its note, shows in the editor of
 * a story about that role, and can be changed and removed again.
 * (planning/STORIES-ON-THE-PROFILE.md § Related links, in sjs-ops.)
 *
 * Self-contained: it adds one link and one story of its own and deletes both.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { sql } from './db';

const URL_TYPED = 'agency.example.com/e2e-probe';
const URL_SAVED = 'https://agency.example.com/e2e-probe';
const NOTE = 'Related links e2e probe: the agency that built the front end';
const STORY_TITLE = 'Related links e2e probe story';

describe('related links', () => {
	const b = useBrowser();
	const errors: string[] = [];

	beforeAll(async () => {
		b.page.on('pageerror', (e) => errors.push(e.message));
		await loginViaUI(b.page);
	});

	afterAll(() => {
		sql(`DELETE FROM related_links WHERE url LIKE '%e2e-probe%'`);
		sql(`DELETE FROM project_stories WHERE title = '${STORY_TITLE}'`);
	});

	it('adds a link to a role, shows it on a story about the role, and removes it', async () => {
		const page = b.page;

		await page.goto('/profile/work-experience');
		await page.waitForLoadState('networkidle');
		await page.locator('a[href^="/profile/work-experience/"]').first().click();
		await page.waitForURL(/\/profile\/work-experience\/\d+$/);
		const roleId = Number(new URL(page.url()).pathname.split('/').pop());
		// The role's links are on its Materials tab.
		await page.goto(`/profile/work-experience/${roleId}/materials`);
		await page.waitForLoadState('networkidle');

		// An unhydrated button is a silent no-op, so retry until the form is there.
		const urlInput = page.locator('#related-link-url');
		for (let attempt = 1; attempt <= 3 && !(await urlInput.isVisible()); attempt++) {
			await page.getByRole('button', { name: 'Add a link' }).click();
			await urlInput.waitFor({ timeout: 5000 }).catch(() => {});
		}
		await urlInput.fill(URL_TYPED);
		await page.locator('#related-link-note').fill(NOTE);
		await page.getByRole('button', { name: 'Add link' }).click();

		// Saved with https:// in front, under the role.
		await expect
			.poll(
				() =>
					sql(`SELECT url, work_experience_id FROM related_links WHERE note = '${NOTE}'`)[0] ?? null
			)
			.toEqual([URL_SAVED, String(roleId)]);
		await page.getByText(NOTE).waitFor();

		// A story about the role lists it, as the writer is given it.
		const profileId = sql(`SELECT profile_id FROM work_experiences WHERE id = ${roleId}`)[0][0];
		const storyId = sql(
			`INSERT INTO project_stories (title, profile_id, work_experience_id, date_created)
			 VALUES ('${STORY_TITLE}', ${profileId}, ${roleId}, now()) RETURNING id`
		)[0][0];
		await page.goto(`/profile/stories/${storyId}`);
		await page.waitForLoadState('networkidle');
		expect(await page.getByText(NOTE).count()).toBe(1);
		expect(await page.locator(`a[href="${URL_SAVED}"]`).count()).toBe(1);

		// Changed on the role's page.
		await page.goto(`/profile/work-experience/${roleId}/materials`);
		await page.waitForLoadState('networkidle');
		await page.getByText(NOTE).waitFor();
		await page.getByRole('button', { name: 'Edit this link' }).first().click();
		await page.locator('#related-link-note').fill(`${NOTE}, edited`);
		await page
			.locator('form', { has: page.locator('#related-link-note') })
			.getByRole('button', { name: 'Save', exact: true })
			.click();
		await expect
			.poll(() => sql(`SELECT note FROM related_links WHERE url = '${URL_SAVED}'`)[0]?.[0])
			.toBe(`${NOTE}, edited`);

		// And removed.
		await page.getByRole('button', { name: 'Remove this link' }).first().click();
		await expect
			.poll(() => sql(`SELECT count(*) FROM related_links WHERE url = '${URL_SAVED}'`)[0][0])
			.toBe('0');

		expect(errors).toEqual([]);
	});
});
