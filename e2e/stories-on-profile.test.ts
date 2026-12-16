/**
 * Browser E2E: interview stories live on the profile, under what they are about.
 *
 * A story started from a role's page arrives linked to that role, is listed
 * under the role on the profile's Stories page, and can be unlinked from its
 * editor. The editor's old address under Interview Prep still opens it.
 * (planning/STORIES-ON-THE-PROFILE.md in sjs-ops.)
 *
 * Self-contained: it writes one story of its own and deletes it again.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { sql } from './db';

const TITLE = 'Stories e2e probe: onboarding a new developer';

describe('stories on the profile', () => {
	const b = useBrowser();
	const errors: string[] = [];

	beforeAll(async () => {
		b.page.on('pageerror', (e) => errors.push(e.message));
		await loginViaUI(b.page);
	});

	afterAll(() => {
		sql(`DELETE FROM project_stories WHERE title = '${TITLE.replace(/'/g, "''")}'`);
	});

	it('writes a story from a role, lists it under the role, and unlinks it', async () => {
		const page = b.page;

		await page.goto('/profile/work-experience');
		await page.waitForLoadState('networkidle');
		await page.locator('a[href^="/profile/work-experience/"]').first().click();
		await page.waitForURL(/\/profile\/work-experience\/\d+$/);
		await page.waitForLoadState('networkidle');
		const roleId = new URL(page.url()).pathname.split('/').pop();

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

		// The list shows it under the role.
		await page.goto('/profile/stories');
		await page.waitForLoadState('networkidle');
		const section = page.locator('section', {
			has: page.locator(`a[href="/profile/work-experience/${roleId}"]`)
		});
		expect(await section.getByText(TITLE).count()).toBe(1);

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

		// Interview Prep keeps the cheat sheets and points at the stories.
		await page.goto('/applications/interview');
		await page.waitForLoadState('networkidle');
		expect(await page.getByText(TITLE).count()).toBe(0);
		expect(await page.locator('a[href="/profile/stories"]').count()).toBeGreaterThan(0);

		expect(errors).toEqual([]);
	});
});
