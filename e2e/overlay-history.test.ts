/**
 * Browser E2E: the older versions of a translation and of an alternative
 * wording, with their Undo, and both on Recent Changes.
 *
 * Self-contained: makes a role of its own and deletes it, with its history.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { sql } from './db';

const DUTCH = 'Leidde het havenkantoor van Lissabon.';
const WORDING = 'Ran the harbour office, with a budget of two million.';

describe('history of translations and wordings', () => {
	const b = useBrowser();

	beforeAll(async () => {
		await loginViaUI(b.page);
	});

	it('undoes and restores both', async () => {
		const page = b.page;
		const [[id]] = sql(
			`INSERT INTO work_experiences (profile_id, name, position, location, description, summary, start_date)
			 VALUES (12, 'Overlay probe', 'Harbour master', 'Lisbon', 'Port', 'Ran the harbour office of Lisbon.', '2020-01-01') RETURNING id`
		);
		sql(
			`INSERT INTO profile_translations (profile_id, entity_type, entity_id, field, locale, value)
			 VALUES (12, 'work_experience', ${id}, 'summary', 'nl', '${DUTCH}')`
		);
		const [[wording]] = sql(
			`INSERT INTO profile_field_variants (profile_id, entity_type, entity_id, field, label, value)
			 VALUES (12, 'work_experience', ${id}, 'summary', 'Budget', '${WORDING}') RETURNING id`
		);
		const dutch = () =>
			sql(
				`SELECT coalesce(max(value), '-') FROM profile_translations
				 WHERE entity_type = 'work_experience' AND entity_id = ${id} AND locale = 'nl'`
			)[0][0];
		const worded = () =>
			sql(`SELECT value FROM profile_field_variants WHERE id = ${wording}`)[0][0];
		const shot = async (name: string) => {
			const path = process.env.SJS_E2E_SHOT;
			if (path) await page.screenshot({ path: path.replace('.png', `-${name}.png`) });
		};

		try {
			await page.setViewportSize({ width: 1280, height: 1000 });
			await page.goto(`/profile/work-experience/${id}`);
			await page.waitForLoadState('networkidle');
			const field = page.locator('[data-field-variants="summary"]');
			const box = field.locator('textarea').first();
			const undo = field.getByRole('button', { name: 'Undo' });

			// A translation.
			await field
				.getByRole('tab', { name: 'NL' })
				.or(field.getByRole('button', { name: 'NL' }))
				.first()
				.click();
			await expect.poll(() => box.inputValue()).toBe(DUTCH);
			await box.click();
			await box.fill('x');
			await expect.poll(dutch, { timeout: 10000 }).toBe('x');
			await undo.waitFor();
			await shot('translation-undo');
			await undo.click();
			await expect.poll(dutch, { timeout: 10000 }).toBe(DUTCH);
			expect(await box.inputValue()).toBe(DUTCH);

			await box.click();
			await box.fill('');
			await expect.poll(dutch, { timeout: 10000 }).toBe('-');
			const clock = field.getByRole('button', { name: /^Older versions of .*\(Dutch\)/ });
			await clock.click({ timeout: 10000 });
			const list = page.getByRole('dialog', { name: /^Older versions of/ });
			await list.getByText(DUTCH).waitFor();
			await shot('translation-list');
			await list
				.getByRole('listitem')
				.filter({ hasText: DUTCH })
				.getByRole('button', { name: 'Restore' })
				.click();
			await expect.poll(dutch, { timeout: 10000 }).toBe(DUTCH);

			// The wording, in English.
			await field
				.getByRole('tab', { name: 'EN' })
				.or(field.getByRole('button', { name: 'EN' }))
				.first()
				.click();
			await field.locator('select').first().selectOption({ label: 'Budget' });
			await expect.poll(() => box.inputValue()).toBe(WORDING);
			await box.click();
			await box.fill('y');
			await expect.poll(worded, { timeout: 10000 }).toBe('y');
			await undo.waitFor();
			await shot('wording-undo');
			await box.click();
			await field.getByRole('button', { name: /^Older versions of/ }).click({ timeout: 10000 });
			await list
				.getByRole('listitem')
				.filter({ hasText: WORDING })
				.getByRole('button', { name: 'Restore' })
				.click();
			await expect.poll(worded, { timeout: 10000 }).toBe(WORDING);
			expect(await box.inputValue()).toBe(WORDING);

			await page.goto('/data/ai-changes');
			await page.getByText('Edit an alternative wording').first().waitFor();
			await page.getByText('Summary (Dutch)').first().waitFor();
			await shot('changes');
		} finally {
			sql(`DELETE FROM profile_field_variants WHERE id = ${wording}`);
			sql(`DELETE FROM work_experiences WHERE id = ${id}`);
			sql(
				`DELETE FROM capability_edits WHERE profile_id = 12 AND ((capability = 'edit_work_experience' AND target->>'id' = '${id}')
				 OR (capability = 'edit_profile_field_variant' AND target->>'id' = '${wording}'))`
			);
		}
	}, 90000);
});
