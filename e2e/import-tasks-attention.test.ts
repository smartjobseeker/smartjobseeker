import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { literal, sql } from './db';

/** The counts above the import tasks list, and the list each one opens. */
describe('import tasks that need a look', () => {
	const ctx = useBrowser();
	const PROFILE = 12;
	const FAILING = 'e2e failing import';
	const SWITCHED_OFF = 'e2e switched-off import';
	const FINE = 'e2e import without trouble';
	const notes = [FAILING, SWITCHED_OFF, FINE].map(literal).join(', ');
	const cleanUp = () =>
		sql(`DELETE FROM search_tasks WHERE profile_id = ${PROFILE} AND note IN (${notes})`);

	beforeAll(async () => {
		cleanUp();
		// No schedule, so nothing runs them. A failed run takes a scraper to make.
		sql(`
			INSERT INTO search_tasks (profile_id, note, status, status_message, is_active, auto_disabled_at)
			VALUES (${PROFILE}, ${literal(FAILING)}, 'error', 'Failed', true, NULL),
				(${PROFILE}, ${literal(SWITCHED_OFF)}, 'error', 'Failed', false, now()),
				(${PROFILE}, ${literal(FINE)}, 'success', NULL, true, NULL)
		`);
		await loginViaUI(ctx.page);
	});

	afterAll(cleanUp);

	it('opens only the failing tasks from the overview, and all of them again', async () => {
		const { page } = ctx;
		const row = (note: string) => page.getByRole('heading', { name: note });

		await page.goto('/home');
		await page.getByRole('link', { name: /\d+ failing/ }).click();
		await row(FAILING).waitFor();
		expect(page.url()).toMatch(/\/jobs\/import\/tasks\?show=failing$/);
		expect(await row(FINE).count()).toBe(0);
		expect(await row(SWITCHED_OFF).count()).toBe(0);

		await page.getByRole('link', { name: /\d+ waiting for you/ }).click();
		await row(SWITCHED_OFF).waitFor();
		expect(await row(FAILING).count()).toBe(0);

		await page.getByRole('link', { name: 'Clear filter', exact: true }).click();
		await row(FINE).waitFor();
		expect(await row(FAILING).count()).toBe(1);
	});
});
