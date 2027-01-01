import { beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';

/**
 * The site picker of "add an import task", in a real browser. Its rules are in
 * the unit tests; this is whether it opens and can be used on the page itself.
 * Nothing is added here: that makes a task.
 */
describe('import task site picker', () => {
	const ctx = useBrowser();
	const field = () => ctx.page.getByRole('textbox', { name: /address of another job board/ });
	const board = (name: RegExp) => ctx.page.locator('form li').filter({ hasText: name });
	const add = () => ctx.page.getByRole('button', { name: 'Add', exact: true });

	beforeAll(async () => {
		await loginViaUI(ctx.page);
		await ctx.page.goto('/jobs/import/tasks');

		// The click can land before the page has hydrated, and an unhydrated
		// button is a silent no-op: the same race `loginViaUI` retries around.
		for (let attempt = 1; attempt <= 3 && !(await field().isVisible()); attempt++) {
			await ctx.page.getByRole('button', { name: /Add Import/ }).click();
			await field()
				.waitFor({ timeout: 5000 })
				.catch(() => {});
		}
	});

	it('is ready to type in, with the boards in sight', async () => {
		const keywords = ctx.page.getByRole('textbox', { name: 'What are you looking for?' });
		expect(await keywords.evaluate((node) => node === document.activeElement)).toBe(true);
		expect(await board(/LinkedIn/).isVisible()).toBe(true);
		expect(await add().count()).toBe(0);
	});

	it('narrows the boards by what is typed, a web address too', async () => {
		for (const typed of ['linked', 'https://www.linkedin.com/jobs']) {
			await field().fill(typed);
			await expect.poll(() => board(/Indeed/).count()).toBe(0);
			expect(await board(/LinkedIn/).count()).toBe(1);
		}
	});

	it('takes the address of a site we do not have', async () => {
		await field().fill('acme.example.com');
		await expect.poll(() => add().count()).toBe(1);
	});

	// The count reads the stored postings. After a quiet time those come from disk,
	// which took 56 seconds once: this is whether it comes, not how fast.
	const COUNT_MS = 120_000;

	it(
		'counts the jobs on a board we store, and offers to add what is picked',
		{ timeout: COUNT_MS + 30_000 },
		async () => {
			await field().fill('');
			await ctx.page.getByRole('textbox', { name: 'What are you looking for?' }).fill('engineer');
			await expect
				.poll(() => board(/Jobicy/).textContent(), { timeout: COUNT_MS })
				.toMatch(/jobs?\b/i);
			await board(/Jobicy/).click();
			await board(/Built In/).click();
			await expect
				.poll(() => ctx.page.getByRole('button', { name: 'Add 2 imports' }).isVisible())
				.toBe(true);
		}
	);
});
