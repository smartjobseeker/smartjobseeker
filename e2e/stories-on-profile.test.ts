/**
 * Browser E2E: interview stories live on the profile, under what they are about.
 *
 * A story started from a role's page arrives linked to that role, is listed
 * on the role's page, and can be unlinked from its editor, after which the
 * Experience list holds it. The Stories tab is gone and its address opens
 * Experience. The editor's old address under Interview Prep still opens it,
 * and Interview Prep itself, whose cheat sheets followed the stories to the
 * profile, sends its visitors to the Cheat Sheets tab.
 * (planning/STORIES-ON-THE-PROFILE.md in sjs-ops.)
 *
 * Self-contained: it writes one story and one cheat sheet of its own and
 * deletes them again.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { sql } from './db';

const TITLE = 'Stories e2e probe: onboarding a new developer';
/** The cheat sheet the second case starts, deleted afterwards. */
let createdSheet: number | null = null;

describe('stories on the profile', () => {
	const b = useBrowser();
	const errors: string[] = [];

	beforeAll(async () => {
		b.page.on('pageerror', (e) => errors.push(e.message));
		await loginViaUI(b.page);
	});

	afterAll(() => {
		sql(`DELETE FROM project_stories WHERE title = '${TITLE.replace(/'/g, "''")}'`);
		if (createdSheet) sql(`DELETE FROM cheat_sheets WHERE id = ${createdSheet}`);
	});

	it('writes a story from a role, lists it on the role, and unlinks it to Experience', async () => {
		const page = b.page;

		await page.goto('/profile/work-experience');
		await page.waitForLoadState('networkidle');
		await page.locator('a[href^="/profile/work-experience/"]').first().click();
		await page.waitForURL(/\/profile\/work-experience\/\d+$/);
		const roleId = new URL(page.url()).pathname.split('/').pop();
		// The role's stories are on its Stories tab.
		await page.goto(`/profile/work-experience/${roleId}/stories`);
		await page.waitForLoadState('networkidle');

		// An unhydrated button is a silent no-op, so retry the click until the
		// form it opens is there.
		const titleInput = page.getByPlaceholder(/What is the story about/);
		for (let attempt = 1; attempt <= 3 && !(await titleInput.isVisible()); attempt++) {
			await page.getByRole('button', { name: 'Write a story about this role' }).click();
			await titleInput.waitFor({ timeout: 5000 }).catch(() => {});
		}
		await titleInput.fill(TITLE);
		await page.getByRole('button', { name: 'Create and write' }).click();
		await page.waitForURL(/\/profile\/stories\/\d+$/);
		await page.waitForLoadState('networkidle');
		const storyId = new URL(page.url()).pathname.split('/').pop();

		// The editor says what it is about.
		await expect
			.poll(() => page.locator('#story-subject').inputValue())
			.toBe(`work_experience:${roleId}`);

		// The editor leads back to the role, and the role's page lists it.
		await page.getByRole('link', { name: 'Back to the role' }).click();
		await page.waitForURL(new RegExp(`/profile/work-experience/${roleId}/stories$`));
		await page.waitForLoadState('networkidle');
		expect(await page.getByText(TITLE).count()).toBe(1);

		// The Stories tab's old address opens Experience.
		await page.goto('/profile/stories');
		await page.waitForLoadState('networkidle');
		expect(new URL(page.url()).pathname).toBe('/profile/work-experience');
		// Linked, it is not in the "not linked" card.
		expect(await page.getByText(TITLE).count()).toBe(0);

		// The old address still opens it.
		await page.goto(`/applications/interview/stories/${storyId}`);
		await page.waitForURL(new RegExp(`/profile/stories/${storyId}$`));
		await page.waitForLoadState('networkidle');

		// Unlinking from the editor.
		await page.locator('#story-subject').selectOption('');
		await expect
			.poll(
				// A lone NULL comes back as no row at all, so ask for a word instead.
				() =>
					sql(
						`SELECT COALESCE(work_experience_id::text, 'none') FROM project_stories WHERE id = ${storyId}`
					)[0]?.[0]
			)
			.toBe('none');

		// Unlinked, Experience holds it.
		await page.goto('/profile/work-experience');
		await page.waitForLoadState('networkidle');
		expect(await page.getByText('Stories not linked to a role').count()).toBe(1);
		expect(await page.getByText(TITLE).count()).toBe(1);

		// Interview Prep's address now opens the Cheat Sheets tab.
		await page.goto('/applications/interview');
		await page.waitForLoadState('networkidle');
		expect(new URL(page.url()).pathname).toBe('/profile/cheat-sheets');
		expect(await page.getByRole('heading', { name: 'Cheat Sheets', exact: true }).count()).toBe(1);
		expect(await page.getByText(TITLE).count()).toBe(0);
		// Stories have no tab of their own any more.
		expect(await page.locator('a[href="/profile/stories"]').count()).toBe(0);
		// No sidebar entry points at the old page.
		expect(await page.locator('a[href="/applications/interview"]').count()).toBe(0);

		expect(errors).toEqual([]);
	});

	it('starts a cheat sheet from its tab, and the editor answers at its old address', async () => {
		const page = b.page;

		await page.goto('/profile/cheat-sheets');
		await page.waitForLoadState('networkidle');
		const add = page.getByRole('button', { name: /Add cheat sheet/ }).first();
		for (let attempt = 1; attempt <= 3 && !/\/cheat-sheets\/\d+$/.test(page.url()); attempt++) {
			await add.click();
			await page.waitForURL(/\/profile\/cheat-sheets\/\d+$/, { timeout: 5000 }).catch(() => {});
		}
		const sheetId = new URL(page.url()).pathname.split('/').pop();
		expect(sheetId).toMatch(/^\d+$/);
		createdSheet = Number(sheetId);
		await page.waitForLoadState('networkidle');
		// Its title is the page's heading.
		expect(await page.getByRole('heading', { name: 'New cheat sheet' }).count()).toBe(1);
		expect(
			await page
				.locator('a[href="/profile/cheat-sheets"]', { hasText: 'Back to cheat sheets' })
				.count()
		).toBe(1);

		await page.goto(`/applications/interview/cheatsheets/${sheetId}`);
		await page.waitForLoadState('networkidle');
		expect(new URL(page.url()).pathname).toBe(`/profile/cheat-sheets/${sheetId}`);

		expect(errors).toEqual([]);
	});
});
