/**
 * Browser E2E: an edit that is not saved as a version survives a refresh, is
 * there in another browser, and ends when it is saved from either.
 *
 * The rules are covered by text-draft.svelte.test.ts against a server in
 * memory; this is the same round trip through the real one.
 *
 * Self-contained: it writes one question and one letter and deletes them.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import type { Page } from 'patchright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { sql } from './db';

/** The test user's seeded application. */
const APP_ID = 16;
const PROBE = 'E2E draft probe, safe to delete';

describe('the unsaved edit of a text', () => {
	const here = useBrowser();
	const elsewhere = useBrowser();
	let id = 0;
	let letterId = 0;
	let leftLetterId = 0;
	const moreLetterIds: number[] = [];
	let path = '';

	const editor = (page: Page) => page.locator('[contenteditable="true"]');
	const stored = (page: Page) => page.getByText(/^Draft saved/).waitFor();
	const drafts = (column: string, of: number) =>
		sql(`SELECT content FROM text_drafts WHERE ${column} = ${of}`).map(([content]) => content);
	/** What a browser says when the user comes back to the tab. */
	const comeBack = (page: Page) =>
		page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));

	beforeAll(async () => {
		id = Number(
			sql(`INSERT INTO application_questions (application_id, question, answer, date_created)
				VALUES (${APP_ID}, '${PROBE}', 'I led a team of four.', now()) RETURNING id`)[0][0]
		);
		sql(`INSERT INTO question_versions (question, content, source)
			VALUES (${id}, 'I led a team of four.', 'manual_edit')`);
		path = `/applications/${APP_ID}/texts/questions/${id}`;
		await loginViaUI(here.page);
		await loginViaUI(elsewhere.page);
	});

	afterAll(() => {
		if (id) sql(`DELETE FROM application_questions WHERE id = ${id}`);
		if (letterId) sql(`DELETE FROM application_letters WHERE id = ${letterId}`);
		if (leftLetterId) sql(`DELETE FROM application_letters WHERE id = ${leftLetterId}`);
		for (const made of moreLetterIds) sql(`DELETE FROM application_letters WHERE id = ${made}`);
	});

	it('is still open after a refresh', async () => {
		await here.page.goto(path, { waitUntil: 'networkidle' });
		await here.page.getByRole('button', { name: 'Edit', exact: true }).last().click();
		await editor(here.page).fill('I led a team of six.');
		await stored(here.page);

		await here.page.reload({ waitUntil: 'networkidle' });
		await expect.poll(() => editor(here.page).innerText()).toBe('I led a team of six.');
		expect(await here.page.getByRole('button', { name: 'Save as version 2' }).isVisible()).toBe(
			true
		);
		// The answer itself has not moved.
		expect(sql(`SELECT answer FROM application_questions WHERE id = ${id}`)[0][0]).toBe(
			'I led a team of four.'
		);
	});

	it('goes on in another browser, and the first one follows', async () => {
		await elsewhere.page.goto(path, { waitUntil: 'networkidle' });
		await expect.poll(() => editor(elsewhere.page).innerText()).toBe('I led a team of six.');
		await editor(elsewhere.page).fill('I led a team of six for two years.');
		await expect
			.poll(() => drafts('question_id', id))
			.toEqual(['I led a team of six for two years.']);

		await comeBack(here.page);
		await expect
			.poll(() => editor(here.page).innerText())
			.toBe('I led a team of six for two years.');
	});

	it('is a version once saved, and no draft in either', async () => {
		await elsewhere.page.getByRole('button', { name: 'Save as version 2' }).click();
		await elsewhere.page.getByText('Version 2').first().waitFor();
		await expect.poll(() => drafts('question_id', id)).toEqual([]);

		await comeBack(here.page);
		await here.page.getByText('Version 2').first().waitFor();
		await expect.poll(() => editor(here.page).count()).toBe(0);
	});

	it('of a new letter makes the letter under the typing', async () => {
		await here.page.goto(`/applications/${APP_ID}/texts/new?type=cover_letter`, {
			waitUntil: 'networkidle'
		});
		await here.page.getByRole('button', { name: 'Write my own' }).click();
		await editor(here.page).click();
		await here.page.keyboard.type('Dear team,');
		await here.page.waitForURL(/\/texts\/\d+$/);
		letterId = Number(here.page.url().split('/').at(-1));
		await here.page.keyboard.type(' hello');
		await expect.poll(() => drafts('letter_id', letterId)).toEqual(['Dear team, hello']);

		await here.page.reload({ waitUntil: 'networkidle' });
		await expect.poll(() => editor(here.page).innerText()).toBe('Dear team, hello');
	});

	it('of a new letter is kept when the page is left at once, and does not call back', async () => {
		const newest = () =>
			Number(
				sql(`SELECT coalesce(max(id), 0) FROM application_letters
					WHERE application_id = ${APP_ID}`)[0][0]
			);
		const before = newest();
		await here.page.goto(`/applications/${APP_ID}/texts/new?type=cover_letter`, {
			waitUntil: 'networkidle'
		});
		// Slow enough that the user is on the next page before the letter is there.
		await here.page.route('**/api/ai/letters/create', async (route) => {
			await new Promise((done) => setTimeout(done, 1500));
			await route.continue();
		});
		await here.page.getByRole('button', { name: 'Write my own' }).click();
		await editor(here.page).click();
		await here.page.keyboard.type('Dear team,');
		await here.page.getByRole('link', { name: 'All Texts' }).click();
		await here.page.waitForURL(/\/texts$/);

		await expect.poll(newest, { timeout: 5000 }).toBeGreaterThan(before);
		leftLetterId = newest();
		await expect.poll(() => drafts('letter_id', leftLetterId)).toEqual(['Dear team,']);
		// The list was loaded before the letter was there, and shows it all the same.
		await here.page.locator(`a[href$="/texts/${leftLetterId}"]`).first().waitFor();
		await here.page.waitForTimeout(1000);
		expect(here.page.url()).toMatch(/\/texts$/);
	});

	it.each([
		['a cover letter', 'cover_letter', 1280],
		['an email', 'email', 1280],
		['a cover letter on a phone', 'cover_letter', 375]
	])('of %s is saved by a click made while the letter is created', async (_, type, width) => {
		const { page } = here;
		await page.setViewportSize({ width, height: 900 });
		await page.goto(`/applications/${APP_ID}/texts/new?type=${type}`, {
			waitUntil: 'networkidle'
		});
		await page.getByRole('button', { name: 'Write my own' }).click();
		const save = page.getByRole('button', { name: 'Save my version' });
		const place = async () => {
			const box = (await save.boundingBox())!;
			return { x: Math.round(box.x), y: Math.round(box.y) };
		};
		await editor(page).click();
		const before = await place();
		await page.keyboard.type('Dear team,');
		expect(await place()).toEqual(before);

		// The press starts before the letter is there and ends after it.
		await save.hover();
		const pressed = await place();
		await page.mouse.down();
		await page.waitForURL(/\/texts\/\d+$/);
		const made = Number(page.url().split('/').at(-1));
		moreLetterIds.push(made);
		await stored(page);
		expect(await place()).toEqual(pressed);
		await page.mouse.up();
		await expect
			.poll(() => sql(`SELECT content FROM letter_versions WHERE letter = ${made}`))
			.toEqual([['Dear team,']]);
	});

	it('is not needed to name a new letter', async () => {
		const { page } = here;
		await page.setViewportSize({ width: 1280, height: 900 });
		await page.goto(`/applications/${APP_ID}/texts/new?type=cover_letter`, {
			waitUntil: 'networkidle'
		});
		await page.getByRole('button', { name: 'Rename' }).click();
		await page.getByRole('textbox', { name: /^Name for this/ }).fill(PROBE);
		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await page.waitForURL(/\/texts\/\d+$/);
		const made = Number(page.url().split('/').at(-1));
		moreLetterIds.push(made);
		await page.getByRole('heading', { name: PROBE }).waitFor();
		expect(sql(`SELECT title FROM application_letters WHERE id = ${made}`)[0][0]).toBe(PROBE);
	});

	it('is not needed to say what a new email replies to', async () => {
		const { page } = here;
		const entry = Number(
			sql(`INSERT INTO application_records (application_id, title, content, date_created)
				VALUES (${APP_ID}, '${PROBE}', 'When can you start?', now()) RETURNING id`)[0][0]
		);
		try {
			await page.goto(`/applications/${APP_ID}/texts/new?type=email`, {
				waitUntil: 'networkidle'
			});
			await page.getByLabel('Replying to').selectOption(String(entry));
			await page.waitForURL(/\/texts\/\d+$/);
			const made = Number(page.url().split('/').at(-1));
			moreLetterIds.push(made);
			await expect
				.poll(() => sql(`SELECT reply_to_record_id FROM application_letters WHERE id = ${made}`))
				.toEqual([[String(entry)]]);
			await expect.poll(() => page.getByLabel('Replying to').inputValue()).toBe(String(entry));
		} finally {
			sql(`DELETE FROM application_records WHERE id = ${entry}`);
		}
	});
});
