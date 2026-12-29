import { beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';

/**
 * The site picker of "add an import task", in a real browser. Its rules are in
 * the unit tests; this is whether it opens and can be used on the page itself.
 * Nothing is picked here: that makes a task.
 */
describe('import task site picker', () => {
	const ctx = useBrowser();
	const field = () => ctx.page.getByRole('textbox', { name: /address of a job board/ });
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
		expect(await field().evaluate((node) => node === document.activeElement)).toBe(true);
		expect(await board(/LinkedIn/).isVisible()).toBe(true);
		expect(await add().isDisabled()).toBe(true);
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
		await expect.poll(() => add().isEnabled()).toBe(true);
	});
});
