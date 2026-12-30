/**
 * Browser E2E: profiles on any other site, on Basic Info.
 *
 * An address typed without https:// is saved under a name from its domain, a
 * half-typed one is held back without touching the ones that are saved, and
 * Undo puts a removed one back. Put on the CV it prints there and not on the
 * resume, until the version hides it.
 *
 * Puts the test user's own list back afterwards.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { literal, sql } from './db';

const PROFILE_ID = 12;
const own = {
	id: 'e2eown',
	name: 'Stack Overflow',
	url: 'https://stackoverflow.com/users/123456/e2e',
	documents: []
};
const added = {
	id: expect.any(String),
	name: 'Gitlab',
	url: 'https://gitlab.com/e2e-probe',
	documents: ['cv']
};

const stored = () =>
	JSON.parse(sql(`SELECT other_profiles FROM profiles WHERE id = ${PROFILE_ID}`)[0][0]);

describe('other profiles', () => {
	const b = useBrowser();
	let before = '';

	beforeAll(async () => {
		before = sql(
			`SELECT coalesce(other_profiles::text, 'null') FROM profiles WHERE id = ${PROFILE_ID}`
		)[0][0];
		sql(
			`UPDATE profiles SET other_profiles = ${literal(JSON.stringify([own]))}::jsonb WHERE id = ${PROFILE_ID}`
		);
		await loginViaUI(b.page);
	});

	afterAll(() => {
		if (!before) return;
		const value = before === 'null' ? 'NULL' : `${literal(before)}::jsonb`;
		sql(`UPDATE profiles SET other_profiles = ${value} WHERE id = ${PROFILE_ID}`);
	});

	it('adds one, holds a half-typed one, and undoes a removal', async () => {
		const page = b.page;
		await page.goto('/profile/edit');
		await page.waitForLoadState('networkidle');

		const addresses = page.getByLabel('Address of your profile');
		const names = page.getByLabel('Name of the site');
		// An unhydrated button is a silent no-op, so retry until the row is there.
		for (let attempt = 1; attempt <= 3 && (await addresses.count()) < 2; attempt++) {
			await page.getByRole('button', { name: 'Add profile' }).click();
			await addresses
				.nth(1)
				.waitFor({ timeout: 5000 })
				.catch(() => {});
		}
		await addresses.nth(1).fill('gitlab.com/e2e-probe');
		await addresses.nth(1).blur();
		expect(await names.nth(1).inputValue()).toBe('Gitlab');
		await expect.poll(stored).toEqual([own, added]);

		// Half typed: said on the page, and what was saved stays saved.
		await addresses.nth(1).fill('https://git');
		await addresses.nth(1).blur();
		await page.getByText("It isn't saved yet").waitFor();
		await page.waitForTimeout(1200);
		expect(stored()).toEqual([own, added]);
		await addresses.nth(1).fill(added.url);
		await addresses.nth(1).blur();

		if (process.env.SJS_E2E_SHOT) {
			await page.waitForTimeout(1500);
			await addresses.nth(1).scrollIntoViewIfNeeded();
			await page.screenshot({ path: process.env.SJS_E2E_SHOT, fullPage: true });
		}

		await page.getByRole('button', { name: 'Remove Stack Overflow' }).click();
		await expect.poll(stored).toEqual([added]);
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(stored).toEqual([own, added]);
		await expect.poll(() => addresses.count()).toBe(2);
	});

	it('prints on the CV alone once put there, and not on a version that hides it', async () => {
		const page = b.page;
		sql(
			`UPDATE profiles SET other_profiles = ${literal(JSON.stringify([own]))}::jsonb WHERE id = ${PROFILE_ID}`
		);
		const [versionId, slug, toggles] = sql(
			`SELECT id, slug, coalesce(toggles::text, 'null') FROM profile_versions
			 WHERE profile_id = ${PROFILE_ID} AND application_id IS NULL ORDER BY id LIMIT 1`
		)[0];
		const profileSlug = sql(`SELECT slug FROM profiles WHERE id = ${PROFILE_ID}`)[0][0];
		const printed = async (document: 'cv' | 'resume') => {
			await page.goto(`/p/${profileSlug}/${document}?version=${slug}`);
			await page.waitForLoadState('networkidle');
			return page.locator(`a[href="${own.url}"]`).count();
		};
		try {
			expect(await printed('cv')).toBe(0);

			await page.goto('/profile/edit');
			await page.waitForLoadState('networkidle');
			await page.getByLabel('Documents that show Stack Overflow').selectOption('cv');
			await expect.poll(stored).toEqual([{ ...own, documents: ['cv'] }]);
			expect(await printed('cv')).toBe(1);
			expect(await printed('resume')).toBe(0);

			await page.goto(`/profile/resume/${versionId}`);
			await page.waitForLoadState('networkidle');
			const box = page.locator('input[name="contactVisible"][value="other:e2eown"]');
			expect(await box.isChecked()).toBe(true);
			await box.uncheck();
			if (process.env.SJS_E2E_SHOT) {
				await page.screenshot({ path: `${process.env.SJS_E2E_SHOT}.version.png` });
			}
			await page.locator('form', { has: box }).locator('button[type="submit"]').first().click();
			await expect
				.poll(() => sql(`SELECT toggles FROM profile_versions WHERE id = ${versionId}`)[0][0])
				.toContain('hide:other:e2eown');
			expect(await printed('cv')).toBe(0);
		} finally {
			const value = toggles === 'null' ? 'NULL' : `${literal(toggles)}::json`;
			sql(`UPDATE profile_versions SET toggles = ${value} WHERE id = ${versionId}`);
		}
	});
});
