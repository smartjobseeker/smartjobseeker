/**
 * Browser E2E — both kinds of project hold a summary, a description and an
 * outcome (sjs-ops planning/PROJECT-SUMMARIES.md).
 *
 * A role's project gained a Summary field, which is what a CV prints, and it
 * starts off the documents until the applicant turns it on. A side project
 * gained a Description and an Outcome for the portfolio. Each field saves as
 * you type through a different path (`sectionRows` for a role's project, the
 * page's own auto-save for a side project), so this checks the value reached
 * the database and came back on a reload.
 *
 * Self-contained: it creates its own projects and deletes them again.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { sql } from './db';

describe('project summaries', () => {
	const b = useBrowser();

	beforeAll(async () => {
		await loginViaUI(b.page);
	});

	it('saves a role project’s summary, and starts it off the documents', async () => {
		const page = b.page;

		await page.goto('/profile/work-experience');
		await page.waitForLoadState('networkidle');
		await page.locator('a[href^="/profile/work-experience/"]').first().click();
		await page.waitForURL(/\/profile\/work-experience\/\d+$/);
		// The role's projects are on a tab of their own.
		await page.goto(`${new URL(page.url()).pathname}/projects`);
		await page.waitForLoadState('networkidle');

		const name = page.getByPlaceholder('Project name');
		for (let attempt = 1; attempt <= 3 && !(await name.isVisible()); attempt++) {
			await page.getByRole('button', { name: 'Add Project' }).click();
			await name.waitFor({ timeout: 5000 }).catch(() => {});
		}
		await name.fill('Summary probe');
		await page.getByRole('button', { name: 'Create and open' }).click();
		await page.waitForURL(/\/projects\/\d+$/);
		const projectUrl = new URL(page.url());
		const projectId = Number(projectUrl.pathname.split('/').pop());

		try {
			const [[tags]] = sql(`SELECT tags FROM work_experience_projects WHERE id = ${projectId}`);
			expect(JSON.parse(tags)).toEqual(expect.arrayContaining(['!resume', '!cv']));

			const summary = page.getByPlaceholder('A few lines on what it was and your part in it');
			await summary.waitFor({ timeout: 15000 });
			const typed = `Rebuilt the checkout, ${Date.now()}`;
			const patched = page.waitForResponse(
				(r) =>
					r.url().includes(`/api/profile-section/work_experience_project/${projectId}`) &&
					r.request().method() === 'PATCH' &&
					r.ok()
			);
			await summary.click();
			await summary.fill(typed);
			await summary.blur();
			await patched;

			expect(
				sql(`SELECT summary FROM work_experience_projects WHERE id = ${projectId}`)[0][0]
			).toBe(typed);

			await page.reload();
			const back = page.getByPlaceholder('A few lines on what it was and your part in it');
			await back.waitFor({ timeout: 15000 });
			expect(await back.inputValue()).toBe(typed);
		} finally {
			await page.request.fetch(
				`${projectUrl.origin}/api/profile-section/work_experience_project/${projectId}`,
				{ method: 'DELETE' }
			);
		}
	}, 90000);

	it('saves a side project’s description and outcome', async () => {
		const page = b.page;

		await page.goto('/profile/side-projects');
		await page.waitForLoadState('networkidle');
		await page.getByRole('button', { name: /Add (Project|First Project)/ }).click();
		await page.locator('#new-name').waitFor({ state: 'visible', timeout: 10000 });
		await page.locator('#new-name').fill('Description probe');
		await page.getByRole('button', { name: 'Create & Edit Details' }).click();
		await page.waitForURL(/\/profile\/side-projects\/\d+$/);
		const projectUrl = new URL(page.url());
		const projectId = Number(projectUrl.pathname.split('/').pop());

		try {
			const description = page.getByPlaceholder(
				'What is it, why did you make it, and how does it work?'
			);
			const outcome = page.getByPlaceholder('What came of it?');
			await description.waitFor({ timeout: 15000 });

			const story = `A tool I wrote, ${Date.now()}`;
			const result = 'Two hundred people use it.';
			await description.click();
			await description.fill(story);
			await outcome.click();
			await outcome.fill(result);
			await outcome.blur();

			await expect
				.poll(
					() => sql(`SELECT description, outcome FROM side_projects WHERE id = ${projectId}`)[0],
					{ timeout: 10000 }
				)
				.toEqual([story, result]);

			await page.reload();
			await description.waitFor({ timeout: 15000 });
			expect(await description.inputValue()).toBe(story);
			expect(await outcome.inputValue()).toBe(result);
		} finally {
			await page.request.fetch(
				`${projectUrl.origin}/api/profile-section/side_project/${projectId}`,
				{ method: 'DELETE' }
			);
		}
	}, 90000);
});
