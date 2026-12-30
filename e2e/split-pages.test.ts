/**
 * Three pages made of many parts, in a real browser: an import task, the devices
 * and an application's activity. Each keeps its state in one place and hands it to
 * the parts, which only shows whole on the page itself: a part that lost track of
 * it still renders.
 *
 * The rows are made here and taken away after. No import is started, and nothing
 * asks a model.
 *
 * Run: npm run test:e2e
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'patchright';
import { loginViaUI, useBrowser } from './browser';
import { literal, sql } from './db';

const APP_ID = 16;

/** Go there the way a link does: the page stays up and gets other data. */
async function follow(page: Page, path: string) {
	await page.evaluate((href) => {
		const link = document.createElement('a');
		link.href = href;
		document.body.append(link);
		link.click();
		link.remove();
	}, path);
	await page.waitForURL((url) => url.pathname === path);
}

describe('an import task', () => {
	const b = useBrowser();
	beforeAll(() => b.page.setDefaultTimeout(8000));
	let first: number;
	let second: number;
	const noteInput = () => b.page.getByRole('textbox', { name: 'Note' });
	const storedNote = (id: number) => sql(`select note from search_tasks where id = ${id}`)[0][0];

	beforeAll(async () => {
		const make = (note: string, term: string) =>
			Number(
				sql(`insert into search_tasks (profile_id, platform_id, status, is_active, note, search_term)
					select a.profile_id, t.platform_id, 'idle', false, ${literal(note)}, ${literal(term)}
					from applications a join search_tasks t on t.profile_id = a.profile_id
					where a.id = ${APP_ID} order by t.id limit 1 returning id`)[0][0]
			);
		first = make('E2E first', 'first term');
		second = make('E2E second', 'second term');
		await loginViaUI(b.page);
	});
	afterAll(() => {
		sql(`delete from search_tasks where id in (${first}, ${second}) and note like 'E2E %'`);
	});

	it('saves its note, and shows it on the page of the task', async () => {
		await b.page.goto(`/jobs/import/tasks/${first}?settings`);
		await b.page.waitForLoadState('networkidle');
		await b.page.getByRole('button', { name: 'More options' }).click();
		expect(await noteInput().inputValue()).toBe('E2E first');
		// A field saves once somebody touched it, which `fill` alone is not.
		await noteInput().click();
		await noteInput().fill('E2E first, changed');
		// Straight back: the page waits for the save.
		await b.page.getByRole('button', { name: 'Done' }).first().click();
		await b.page.getByText('E2E first, changed').first().waitFor();
		expect(storedNote(first)).toBe('E2E first, changed');
	});

	it('takes nothing along to another task', async () => {
		await follow(b.page, `/jobs/import/tasks/${second}`);
		await b.page.getByText('E2E second', { exact: true }).first().waitFor();
		expect(await b.page.getByText('E2E first, changed').count()).toBe(0);
		await b.page.getByText('second term').first().waitFor();
	});

	it('has no browser buttons while no import runs', async () => {
		expect(await b.page.getByRole('button', { name: /(watch|open) the browser/i }).count()).toBe(0);
		expect(await b.page.getByTitle('Hide the browser').count()).toBe(0);
	});
});

describe('the devices', () => {
	const b = useBrowser();
	beforeAll(() => b.page.setDefaultTimeout(8000));
	const NAME = `E2E device ${Date.now()}`;
	const row = () =>
		b.page.locator('div.p-4').filter({ has: b.page.getByText(NAME, { exact: true }) });

	beforeAll(() => loginViaUI(b.page));
	afterAll(() => {
		sql(`delete from api_keys where name like ${literal(`${NAME}%`)}`);
	});

	it('makes a key and says how to connect it', async () => {
		await b.page.goto('/jobs/import/devices');
		await b.page.waitForLoadState('networkidle');
		await b.page.getByRole('button', { name: 'New Key' }).click();
		await b.page.locator('input[type="text"]').last().fill(NAME);
		await b.page.getByRole('button', { name: /^(Create|Generate)/ }).click();

		await b.page.getByRole('heading', { name: `Connect "${NAME}"` }).waitFor();
		await b.page.getByText('Waiting for your device to connect…').waitFor();
		// The command holds the key itself, not the name of a variable.
		const key = await b.page.locator('code.truncate').first().innerText();
		expect(key.trim().length).toBeGreaterThan(20);
		expect(await b.page.locator('pre').first().innerText()).toContain(key.trim());
		await b.page.getByTitle('Dismiss').click();
		expect(await b.page.getByText('Waiting for your device to connect…').count()).toBe(0);
	});

	it('renames it, and opens the share dialog for it', async () => {
		await row().first().getByTitle('More actions').click();
		await b.page.getByRole('button', { name: 'Rename' }).click();
		const input = b.page.locator('div.p-4 input[type="text"]');
		expect(await input.inputValue()).toBe(NAME);
		await input.fill(`${NAME} b`);
		await input.press('Enter');
		await b.page.getByText(`${NAME} b`, { exact: true }).waitFor();

		const renamed = b.page
			.locator('div.p-4')
			.filter({ has: b.page.getByText(`${NAME} b`, { exact: true }) });
		await renamed.first().getByTitle('More actions').click();
		await b.page.getByRole('button', { name: /^Share/ }).click();
		await b.page.getByRole('heading', { name: /Share/ }).first().waitFor();
	});
});

describe("an application's activity", () => {
	const b = useBrowser();
	beforeAll(() => b.page.setDefaultTimeout(8000));
	const card = (title: string) => b.page.locator('div[id^="r"]').filter({ hasText: title });

	beforeAll(async () => {
		sql(`insert into application_records (application_id, record_type, title, content, extraction_status)
			values (${APP_ID}, 'interview_recap', 'E2E note', 'Something to remember.', 'none'),
				(${APP_ID}, 'message', 'E2E email', 'Thanks for applying.', 'none')`);
		// The type filter is there from ten entries on.
		sql(`insert into application_records (application_id, record_type, title, content, extraction_status)
			select ${APP_ID}, 'note', 'E2E filler ' || n, 'Nothing much.', 'none' from generate_series(1, 9) n`);
		await loginViaUI(b.page);
		await b.page.goto(`/applications/${APP_ID}/activity`);
		await b.page.waitForLoadState('networkidle');
	});
	afterAll(() => {
		sql(`delete from application_records where application_id = ${APP_ID} and title like 'E2E %'`);
	});

	it('keeps an edit open while the list is filtered', async () => {
		await card('E2E email')
			.getByRole('button', { name: /E2E email/ })
			.click();
		await b.page.getByRole('button', { name: 'Edit', exact: true }).click();
		const title = b.page.locator('input[name="title"]');
		expect(await title.inputValue()).toBe('E2E email');
		await title.fill('E2E email, half typed');

		await b.page.getByRole('button', { name: 'Interview recap', exact: true }).click();
		await expect.poll(() => title.count()).toBe(0);
		expect(await card('E2E note').count()).toBe(1);
		await b.page.getByRole('button', { name: 'All', exact: true }).click();
		expect(await title.inputValue()).toBe('E2E email, half typed');
		await b.page.getByRole('button', { name: 'Cancel', exact: true }).click();
		await card('E2E email').waitFor();
	});

	it('deletes the entry it asked about, and only that one', async () => {
		await card('E2E note')
			.getByRole('button', { name: /E2E note/ })
			.click();
		// In the card: the page has a Delete of its own, for the application.
		await card('E2E note').getByRole('button', { name: 'Delete', exact: true }).click();
		await b.page.getByText('Delete "E2E note"?').waitFor();
		await b.page.getByRole('button', { name: 'Confirm' }).click();
		await expect.poll(() => card('E2E note').count(), { timeout: 10000 }).toBe(0);
		expect(await card('E2E email').count()).toBe(1);
	});
});
