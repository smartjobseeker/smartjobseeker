/**
 * Browser E2E — an interview in progress on a project's Details tab survives a
 * refresh, and its answer fields grow with what is typed.
 *
 * The interview lives in the browser until it is applied (ProjectInterview.svelte
 * keeps it in sessionStorage). Before that, a reload dropped the questions and
 * every answer typed so far. Only a browser can see this: nothing about it
 * reaches the server.
 *
 * No model call: the test plants an interview in sessionStorage the way the
 * component writes one, then reloads and types into it.
 *
 * Self-contained: it creates a project of its own through the add form and
 * deletes it again. Prerequisites: dev stack running, test user seeded (see
 * browser.test.ts).
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';

const QUESTION = 'What did the team need from this project?';

describe('a project interview across a refresh', () => {
	const b = useBrowser();

	beforeAll(async () => {
		await loginViaUI(b.page);
	});

	it('keeps the questions and answers, and grows the answer field', async () => {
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
		await name.fill('Interview refresh probe');
		await page.getByRole('button', { name: 'Create and open' }).click();
		await page.waitForURL(/\/projects\/\d+$/);
		const projectUrl = new URL(page.url());
		const projectId = projectUrl.pathname.split('/').pop();

		try {
			await page.getByRole('button', { name: 'Interview me about it' }).waitFor();
			await page.evaluate(
				({ key, question }) => {
					sessionStorage.setItem(
						key,
						JSON.stringify({
							v: 1,
							open: true,
							asked: [{ question, why: 'Description', answer: 'A booking tool.' }],
							enough: false,
							draft: null,
							fields: [],
							tech: []
						})
					);
				},
				{ key: `sjs:project-interview:work_experience_project:${projectId}`, question: QUESTION }
			);

			await page.reload();
			const answer = page.getByLabel(QUESTION);
			await answer.waitFor({ timeout: 15000 });
			expect(await answer.inputValue()).toBe('A booking tool.');

			const before = await answer.evaluate((el) => el.getBoundingClientRect().height);
			const typed = Array.from({ length: 8 }, (_, i) => `Line ${i + 1} of the answer.`).join('\n');
			await answer.fill(typed);
			await expect
				.poll(() => answer.evaluate((el) => el.getBoundingClientRect().height))
				.toBeGreaterThan(before);

			await page.reload();
			const again = page.getByLabel(QUESTION);
			await again.waitFor({ timeout: 15000 });
			await expect.poll(() => again.inputValue(), { timeout: 10000 }).toBe(typed);
		} finally {
			await page.request.fetch(
				`${projectUrl.origin}/api/profile-section/work_experience_project/${projectId}`,
				{ method: 'DELETE' }
			);
		}
	}, 90000);
});
