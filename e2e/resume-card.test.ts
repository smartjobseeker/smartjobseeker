/**
 * Browser E2E for the application's resume page: which state it is in.
 *
 * Without a document it offers to tailor one, with the general versions a click
 * away. With one, the page is that document, and what is rarely changed is
 * behind Options. Changing the document itself is
 * resume-document-editor.test.ts.
 *
 * Nothing here generates a tailored version. Clicking "Tailor" spends a real
 * model call, and the selection it runs is covered by tailoring.test.ts. The
 * tailored version this needs is made by hiding one item, which costs nothing
 * and ends at the same place: a version owned by this application, recorded as
 * what goes out. Depending on a previous run having left one made the whole
 * file fail whenever it ran before the editor's, which deletes it.
 *
 * Prerequisites: dev stack up, test user seeded (see browser.test.ts).
 *
 * Run: npm run test:e2e
 */

import { describe, expect, it } from 'vitest';
import { commitPickedVersion, loginViaUI, useBrowser } from './browser';
import type { Page } from 'patchright';

const APP_ID = 16;

async function ensureTailored(page: Page) {
	if (await page.getByRole('button', { name: 'Tailor again' }).count()) return;

	if (!(await page.getByRole('button', { name: 'Options' }).count())) {
		await page.getByRole('button', { name: 'Use a general version' }).click();
		await page.getByLabel('Version to send').selectOption({ index: 1 });
		await commitPickedVersion(page);
	}
	await page.locator('li[data-switch][aria-pressed="true"]').first().click();
	await page.getByText('tailored for this job').waitFor({ state: 'visible', timeout: 20000 });
}

describe('resume page', () => {
	const b = useBrowser();

	it('is the document that goes out, with what can be done with it', async () => {
		await loginViaUI(b.page);
		await b.page.goto(`/applications/${APP_ID}/resume`);
		await b.page.waitForLoadState('networkidle');
		await ensureTailored(b.page);

		expect(
			await b.page.getByRole('heading', { name: /^Tailor your (resume|CV)$/ }).isVisible()
		).toBe(true);
		expect(await b.page.getByText('tailored for this job').isVisible()).toBe(true);
		expect(await b.page.getByRole('button', { name: 'Tailor again' }).isVisible()).toBe(true);
		expect(await b.page.locator('.document-sheet, .resume').first().isVisible()).toBe(true);
	});

	it('keeps what is rarely changed behind Options', async () => {
		expect(await b.page.getByLabel('Version to send').count()).toBe(0);

		await b.page.getByRole('button', { name: 'Options' }).click();
		await b.page.getByLabel('Version to send').waitFor({ state: 'visible' });
		for (const name of ['Keep as a general version', 'Delete the tailored version']) {
			expect(await b.page.getByRole('button', { name }).isVisible()).toBe(true);
		}
		// Nothing to forget while a tailored version exists: deleting it is that.
		expect(await b.page.getByRole('button', { name: 'Clear this record' }).count()).toBe(0);

		await b.page.getByRole('button', { name: 'Cancel', exact: true }).click();
		await b.page.getByLabel('Version to send').waitFor({ state: 'detached' });
	});

	it('goes back to the offer once the tailored version is deleted', async () => {
		await b.page.getByRole('button', { name: 'Options' }).click();
		await b.page.getByRole('button', { name: 'Delete the tailored version' }).click();
		await b.page.getByRole('button', { name: 'Delete it' }).click();

		await b.page.getByRole('button', { name: 'Use a general version' }).click();
		await b.page.getByLabel('Version to send').waitFor({ state: 'visible' });
	});
});
