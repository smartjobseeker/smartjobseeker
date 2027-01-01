/**
 * Browser E2E for changing this job's document on the page itself.
 *
 * The first change on a general version creates this application's own version
 * and records it. That is the whole "start from a pre-made version and adjust
 * it" flow, and it is three writes deep on the server where nothing else would
 * notice it breaking.
 *
 * Typing is here rather than in a component test because a contenteditable,
 * the cursor and what a click outside does are the browser's own.
 *
 * Prerequisites: dev stack up, test user seeded (see browser.test.ts).
 *
 * Run: npm run test:e2e
 */

import { describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser, useGeneralVersion } from './browser';
import type { Page } from 'patchright';

const APP_ID = 16;

/** The first achievement, which a click hides. The first item of all is a contact detail. */
const toHide = (page: Page) =>
	page.locator('[data-switch^="work_experience_achievement:"][aria-pressed="true"]').first();
const byKey = (page: Page, key: string | null, on: boolean) =>
	page.locator(`[data-switch="${key}"][aria-pressed="${on}"]`);

describe('changing the document for this job', () => {
	const b = useBrowser();
	/** The achievement the tests move, by the key its element carries. */
	let moved: string | null = null;
	/** The profile's own summary, which has to come back. */
	let summary = '';

	const summaryField = () => b.page.locator('[data-wording^="profile:"][data-wording$=":summary"]');
	const typing = () => b.page.locator('[data-editing]');

	it('has nothing to change while no document is chosen', async () => {
		await loginViaUI(b.page);
		await b.page.goto(`/applications/${APP_ID}/resume`);
		await b.page.waitForLoadState('networkidle');

		// Back to nothing, when an earlier run left something. Each step waits for
		// its own button to go, not for the network, which is idle a beat before
		// the re-render lands.
		const options = b.page.getByRole('button', { name: 'Options' });
		if (await options.count()) {
			await options.click();
			const del = b.page.getByRole('button', { name: 'Delete the tailored version' });
			const clear = b.page.getByRole('button', { name: 'Clear this record' });
			await del.or(clear).waitFor({ state: 'visible' });
			if (await del.count()) {
				await del.click();
				await b.page.getByRole('button', { name: 'Delete it' }).click();
			} else {
				await clear.click();
				await b.page.getByRole('button', { name: 'Clear', exact: true }).click();
			}
			await options.waitFor({ state: 'detached' });
		}

		expect(await b.page.locator('[data-switch]').count()).toBe(0);
	});

	it('shows the general version you pick, with everything on it clickable', async () => {
		await useGeneralVersion(b.page);

		await toHide(b.page).waitFor({ state: 'visible' });
		expect(await b.page.getByText('Click on anything you want to change').isVisible()).toBe(true);
	});

	it("makes the version this job's own on the first change", async () => {
		moved = await toHide(b.page).getAttribute('data-switch');
		await byKey(b.page, moved, true).click();

		// Changing what a document shows for one job IS tailoring it, so the
		// record follows, the same way generating one does.
		await b.page.getByText('tailored for this job').waitFor({ state: 'visible', timeout: 20000 });
		// Hidden, and still on the page to click again.
		await byKey(b.page, moved, false).waitFor({ state: 'visible' });
	});

	it('leaves hidden items out of sight when asked to', async () => {
		const show = b.page.getByLabel('Show hidden items');
		await show.uncheck();
		await byKey(b.page, moved, false).waitFor({ state: 'detached' });
		await show.check();
		await byKey(b.page, moved, false).waitFor({ state: 'visible' });
	});

	it('shows an item again', async () => {
		await byKey(b.page, moved, false).click();
		await byKey(b.page, moved, true).waitFor({ state: 'visible' });
	});

	it('hides and shows a whole role, which tailoring itself may not', async () => {
		const role = await b.page
			.locator('[data-switch^="work_experience:"][aria-pressed="true"]')
			.first()
			.getAttribute('data-switch');
		await byKey(b.page, role, true).click();
		await byKey(b.page, role, false).waitFor({ state: 'visible' });

		await b.page.locator(`[data-off] [data-switch="${moved}"]`).hover();
		await b.page.getByText('Shows its role too').waitFor({ state: 'visible' });

		// What is in a hidden role brings the role back with it.
		await byKey(b.page, moved, false).click();
		await byKey(b.page, role, true).waitFor({ state: 'visible' });
		await byKey(b.page, moved, true).waitFor({ state: 'visible' });
	});

	// A run never reaches a skill the job doesn't require, and hiding one used to
	// ask the run's candidate list whether the base printed it, which said no for
	// every such skill and saved nothing at all.
	it('hides and shows a skill', async () => {
		const skill = await b.page
			.locator('[data-switch^="tech_skill:"][aria-pressed="true"]')
			.first()
			.getAttribute('data-switch');
		await byKey(b.page, skill, true).click();
		await byKey(b.page, skill, false).waitFor({ state: 'visible' });
		await byKey(b.page, skill, false).click();
		await byKey(b.page, skill, true).waitFor({ state: 'visible' });
	});

	// SvelteKit takes every saved form for a page load, and moves the focus to the top.
	it('stays where you are while a change is saved', async () => {
		const skill = await b.page
			.locator('[data-switch^="tech_skill:"][aria-pressed="true"]')
			.first()
			.getAttribute('data-switch');
		const saved = async (on: boolean) => {
			await byKey(b.page, skill, on).waitFor({ state: 'visible' });
			await b.page.locator('[data-pending]').waitFor({ state: 'detached' });
		};
		await byKey(b.page, skill, true).focus();
		await b.page.keyboard.press('Enter');
		await saved(false);
		const focused = b.page.locator(':focus');
		expect(await focused.getAttribute('data-switch')).toBe(skill);

		// Typing begun before a save is done goes on, and is still there.
		let answer = () => {};
		const held = new Promise<void>((resolve) => (answer = resolve));
		await b.page.route(/setItemState/, async (route) => {
			await held;
			await route.continue();
		});
		await b.page.keyboard.press('Enter');
		await summaryField().click();
		await typing().fill('Written meanwhile');
		answer();
		await saved(true);
		await b.page.unroute(/setItemState/);
		await b.page.keyboard.type(', and after.');
		expect((await typing().innerText()).trim()).toBe('Written meanwhile, and after.');
		await b.page.keyboard.press('Escape');
		await typing().waitFor({ state: 'detached' });
	});

	it('hides and shows a contact detail', async () => {
		const contact = await b.page
			.locator('[data-switch^="contact:"][aria-pressed="true"]')
			.first()
			.getAttribute('data-switch');
		await byKey(b.page, contact, true).click();
		await byKey(b.page, contact, false).waitFor({ state: 'visible' });
		await byKey(b.page, contact, false).click();
		await byKey(b.page, contact, true).waitFor({ state: 'visible' });
	});

	it('keeps a summary typed on the page, for this job only', async () => {
		summary = (await summaryField().innerText()).trim();
		await summaryField().click();
		await typing().fill('Written for this job.');
		// Clicking away saves.
		await b.page.getByRole('heading', { name: /^Tailor your/ }).click();
		await typing().waitFor({ state: 'detached' });

		await b.page.reload();
		await b.page.waitForLoadState('networkidle');
		expect((await summaryField().innerText()).trim()).toBe('Written for this job.');
	});

	it('forgets what is typed on Escape', async () => {
		await summaryField().click();
		await typing().fill('Not this.');
		await b.page.keyboard.press('Escape');
		await typing().waitFor({ state: 'detached' });
		expect((await summaryField().innerText()).trim()).toBe('Written for this job.');
	});

	it("asks before it drops your text for the profile's own", async () => {
		await summaryField().click();
		await b.page.getByRole('button', { name: 'Use default summary' }).click();
		await b.page.getByText('Delete your text for this job?').waitFor({ state: 'visible' });
		await b.page.getByRole('button', { name: 'Delete and use default summary' }).click();
		await typing().waitFor({ state: 'detached' });

		expect((await summaryField().innerText()).trim()).toBe(summary);
	});

	it('leaves nothing behind for the next file', async () => {
		const options = b.page.getByRole('button', { name: 'Options' });
		await options.click();
		await b.page.getByRole('button', { name: 'Delete the tailored version' }).click();
		await b.page.getByRole('button', { name: 'Delete it' }).click();
		// The tailored version has a "Use a general version" too, which goes with it.
		await options.waitFor({ state: 'detached' });
		await b.page.getByRole('button', { name: 'Use a general version' }).waitFor({
			state: 'visible'
		});
	});
});
