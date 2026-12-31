/**
 * Browser E2E: a text field's older versions, on a role project.
 *
 * The clock appears once a save has replaced something, lists what was there,
 * and Restore saves it back as if it had been typed. Clear deletes it.
 *
 * Self-contained: makes a project of its own and deletes it, with its history.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { literal, sql } from './db';

const ORIGINAL =
	'Moved the billing service to a queue, so a slow provider no longer blocked orders.';

describe('field history', () => {
	const b = useBrowser();

	beforeAll(async () => {
		await loginViaUI(b.page);
	});

	it('restores a text that a stray key replaced', async () => {
		const page = b.page;
		const [[role]] = sql(`SELECT id FROM work_experiences WHERE profile_id = 12 LIMIT 1`);
		const [[id]] = sql(
			`INSERT INTO work_experience_projects (work_experience_id, name, description, url)
			 VALUES (${role}, 'History probe', '${ORIGINAL}', 'https://example.com/billing') RETURNING id`
		);
		const stored = () =>
			sql(`SELECT description FROM work_experience_projects WHERE id = ${id}`)[0][0];

		try {
			await page.goto(`/profile/work-experience/${role}/projects/${id}`);
			await page.waitForLoadState('networkidle');
			const description = page.getByPlaceholder('What was the project, and what did you do on it?');
			const clock = page.getByRole('button', { name: 'Older versions of Description' });
			await description.waitFor({ timeout: 15000 });
			expect(await clock.count()).toBe(0);

			await description.click();
			await description.fill('`');
			await expect.poll(stored, { timeout: 10000 }).toBe('`');

			await clock.waitFor({ timeout: 10000 });
			await clock.click();
			const list = page.getByRole('dialog', { name: 'Older versions of Description' });
			await list.getByText(ORIGINAL).waitFor();
			if (process.env.SJS_E2E_SHOT) await page.screenshot({ path: process.env.SJS_E2E_SHOT });

			await list.getByRole('button', { name: 'Restore' }).click();
			expect(await description.inputValue()).toBe(ORIGINAL);
			await expect.poll(stored, { timeout: 10000 }).toBe(ORIGINAL);
			await list.waitFor({ state: 'detached' });

			// What it replaced is in the list now, although both were seconds apart.
			await clock.click();
			await list.getByRole('button', { name: '`', exact: true }).waitFor();
			await page.keyboard.press('Escape');

			// On a phone, and cleared for good.
			await page.setViewportSize({ width: 390, height: 844 });
			await description.fill('Moved the billing service to a queue.');
			await clock.waitFor({ timeout: 10000 });
			await clock.click();
			await list.getByText(ORIGINAL).waitFor();
			const box = await list.boundingBox();
			expect(box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844).toBe(true);
			if (process.env.SJS_E2E_SHOT) {
				await page.screenshot({ path: process.env.SJS_E2E_SHOT.replace('.png', '-phone.png') });
			}
			// The page's menu button floats in the same corner.
			await list
				.getByRole('button', { name: 'Restore' })
				.first()
				.click({ trial: true, timeout: 3000 });
			page.once('dialog', (dialog) => void dialog.accept());
			await list.getByRole('button', { name: 'Clear history' }).click();
			await list.waitFor({ state: 'detached' });
			await clock.waitFor({ state: 'detached' });
			expect(
				sql(
					`SELECT count(*) FROM capability_edits WHERE profile_id = 12
					 AND target->>'id' = '${id}' AND previous ? 'description'`
				)[0][0]
			).toBe('0');
		} finally {
			sql(`DELETE FROM work_experience_projects WHERE id = ${id}`);
			sql(
				`DELETE FROM capability_edits WHERE profile_id = 12 AND capability LIKE '%\\_work\\_experience\\_project' AND target->>'id' = '${id}'`
			);
		}
	}, 90000);

	it('has a clock on a plain field too: the company of a role', async () => {
		const page = b.page;
		const [[id]] = sql(
			`INSERT INTO work_experiences (profile_id, name, position, location, description, summary, start_date)
			 VALUES (12, 'Harbour office of Lisbon', 'History probe', 'Lisbon', 'Port', '', '2020-01-01') RETURNING id`
		);
		const stored = () => sql(`SELECT name FROM work_experiences WHERE id = ${id}`)[0][0];

		try {
			await page.setViewportSize({ width: 1280, height: 900 });
			await page.goto(`/profile/work-experience/${id}`);
			await page.waitForLoadState('networkidle');
			const company = page.locator('#edit-name');
			await company.click();
			await company.fill('zz');
			await expect.poll(stored, { timeout: 10000 }).toBe('zz');

			await page.getByRole('button', { name: 'Older versions of Company name' }).click();
			await page
				.getByRole('dialog', { name: 'Older versions of Company name' })
				.getByRole('button', { name: 'Restore' })
				.click();
			await expect.poll(stored, { timeout: 10000 }).toBe('Harbour office of Lisbon');
		} finally {
			sql(`DELETE FROM work_experiences WHERE id = ${id}`);
			sql(
				`DELETE FROM capability_edits WHERE profile_id = 12 AND capability LIKE '%\\_work\\_experience' AND target->>'id' = '${id}'`
			);
		}
	}, 90000);

	it('has a clock in the popup of an achievement, where Escape closes the list alone', async () => {
		const page = b.page;
		const [[role]] = sql(`SELECT id FROM work_experiences WHERE profile_id = 12 LIMIT 1`);
		const [[id]] = sql(
			`INSERT INTO work_experience_achievements (work_experience_id, description)
			 VALUES (${role}, 'History probe: cut the nightly import to twenty minutes.') RETURNING id`
		);
		const stored = () =>
			sql(`SELECT description FROM work_experience_achievements WHERE id = ${id}`)[0][0];
		const original = stored();

		try {
			await page.goto(`/profile/work-experience/${role}`);
			await page.waitForLoadState('networkidle');
			await page.getByText(original).click();
			const text = page.getByPlaceholder('Describe your achievement...');
			await text.click();
			await text.fill('q');
			await expect.poll(stored, { timeout: 10000 }).toBe('q');

			const clock = page
				.locator('.app-modal-portaled')
				.getByRole('button', { name: 'Older versions of Description' });
			const list = page.getByRole('dialog', { name: 'Older versions of Description' });
			await clock.click();
			await list.getByText(original).waitFor();
			await page.keyboard.press('Escape');
			await list.waitFor({ state: 'detached' });
			expect(await text.isVisible()).toBe(true);

			await clock.click();
			await list.getByRole('button', { name: 'Restore' }).click();
			await expect.poll(stored, { timeout: 10000 }).toBe(original);
			expect(await text.inputValue()).toBe(original);
		} finally {
			sql(`DELETE FROM work_experience_achievements WHERE id = ${id}`);
			sql(
				`DELETE FROM capability_edits WHERE profile_id = 12 AND capability LIKE '%\\_work\\_experience\\_achievement' AND target->>'id' = '${id}'`
			);
		}
	}, 90000);

	it('has a clock on a highlight, which saves as you type', async () => {
		const page = b.page;
		const original = 'History probe: maps of harbours';
		const [[id]] = sql(
			`INSERT INTO highlights (profile_id, text) VALUES (12, '${original}') RETURNING id`
		);
		const stored = () => sql(`SELECT text FROM highlights WHERE id = ${id}`)[0][0];

		try {
			// The one way there: it has no tab.
			await page.goto('/profile/portfolio');
			await page.waitForLoadState('networkidle');
			if (process.env.SJS_E2E_SHOT) await page.screenshot({ path: process.env.SJS_E2E_SHOT });
			await page.getByRole('link', { name: 'Edit highlights and services' }).click();
			await page.waitForURL('**/profile/highlights');
			await page.waitForLoadState('networkidle');
			await page
				.getByText(original, { exact: true })
				.locator('xpath=ancestor::div[.//button[@aria-label="Edit"]][1]')
				.getByRole('button', { name: 'Edit' })
				.click();
			const text = page.locator(`#edit-text-${id}`);
			await text.click();
			await text.fill('zz');
			await expect.poll(stored, { timeout: 10000 }).toBe('zz');

			if (process.env.SJS_E2E_SHOT) {
				await page.screenshot({ path: process.env.SJS_E2E_SHOT.replace('.png', '-edit.png') });
			}
			await page.getByRole('button', { name: 'Older versions of Text' }).click();
			await page
				.getByRole('dialog', { name: 'Older versions of Text' })
				.getByRole('button', { name: 'Restore' })
				.click();
			await expect.poll(stored, { timeout: 10000 }).toBe(original);
			await page.getByRole('button', { name: 'Done' }).click();
			await page.getByText(original, { exact: true }).waitFor();
		} finally {
			sql(`DELETE FROM highlights WHERE id = ${id}`);
			sql(
				`DELETE FROM capability_edits WHERE profile_id = 12 AND capability LIKE '%\\_highlight' AND target->>'id' = '${id}'`
			);
		}
	}, 90000);

	it('has a clock on the name of a language', async () => {
		const page = b.page;
		const [[id]] = sql(
			`INSERT INTO languages (profile_id, name) VALUES (12, 'Harbour Creole') RETURNING id`
		);
		const stored = () => sql(`SELECT name FROM languages WHERE id = ${id}`)[0][0];

		try {
			await page.goto('/profile/languages');
			await page.waitForLoadState('networkidle');
			const name = page.getByRole('textbox', { name: 'Language', exact: true }).last();
			expect(await name.inputValue()).toBe('Harbour Creole');
			await name.click();
			await name.fill('zz');
			await expect.poll(stored, { timeout: 10000 }).toBe('zz');
			await page.getByRole('button', { name: 'Older versions of Language' }).click();
			await page
				.getByRole('dialog', { name: 'Older versions of Language' })
				.getByRole('button', { name: 'Restore' })
				.click();
			await expect.poll(stored, { timeout: 10000 }).toBe('Harbour Creole');
		} finally {
			sql(`DELETE FROM languages WHERE id = ${id}`);
			sql(
				`DELETE FROM capability_edits WHERE profile_id = 12 AND capability LIKE '%\\_language' AND target->>'id' = '${id}'`
			);
		}
	}, 90000);

	it('has a clock on a skill, which saves as you type', async () => {
		const page = b.page;
		const [[category]] = sql(
			`SELECT id FROM tech_skill_categories WHERE profile_id = 12 ORDER BY sort LIMIT 1`
		);
		const [[id]] = sql(
			`INSERT INTO tech_skills (category_id, name, sort) VALUES (${category}, 'Harbourmark', 999) RETURNING id`
		);
		const stored = () => sql(`SELECT name FROM tech_skills WHERE id = ${id}`)[0][0];

		try {
			await page.goto('/profile/skills');
			await page.waitForLoadState('networkidle');
			await page.getByRole('button', { name: 'Harbourmark' }).click();
			const name = page.getByPlaceholder('Skill name');
			await name.click();
			await name.fill('zz');
			await expect.poll(stored, { timeout: 10000 }).toBe('zz');
			await page.getByRole('button', { name: 'Older versions of Name' }).click();
			await page
				.getByRole('dialog', { name: 'Older versions of Name' })
				.getByRole('button', { name: 'Restore' })
				.click();
			await expect.poll(stored, { timeout: 10000 }).toBe('Harbourmark');
			await page.getByRole('button', { name: 'Done' }).click();
			await name.waitFor({ state: 'detached' });
		} finally {
			sql(`DELETE FROM tech_skills WHERE id = ${id}`);
			sql(
				`DELETE FROM capability_edits WHERE profile_id = 12 AND capability LIKE '%\\_skill' AND target->>'id' = '${id}'`
			);
		}
	}, 90000);

	it('undoes one text of About You, long after its save, and leaves the others', async () => {
		const page = b.page;
		const stored = (field: string) =>
			sql(`SELECT coalesce(${field}, '') FROM profiles WHERE id = 12`)[0][0];
		const original = stored('headline');
		// As JSON: a line break or an empty column comes back as it was.
		const [[before]] = sql(
			`SELECT json_build_object('headline', headline, 'subtitle', subtitle) FROM profiles WHERE id = 12`
		);
		const [[lastEdit]] = sql(`SELECT coalesce(max(id), 0) FROM capability_edits`);

		try {
			await page.goto('/profile/about');
			await page.waitForLoadState('networkidle');
			const field = (name: string) => page.locator(`[data-field-variants="${name}"]`);
			for (const name of ['subtitle', 'headline']) {
				const box = field(name).getByRole('textbox');
				await box.click();
				await box.fill(`Undo probe ${name}`);
				await expect.poll(() => stored(name), { timeout: 10000 }).toBe(`Undo probe ${name}`);
			}

			await field('headline').getByText('Changed').waitFor({ timeout: 10000 });
			if (process.env.SJS_E2E_SHOT) await page.screenshot({ path: process.env.SJS_E2E_SHOT });
			await field('headline').getByRole('button', { name: 'Undo' }).click();
			await expect.poll(() => stored('headline'), { timeout: 10000 }).toBe(original);
			expect(await field('headline').getByRole('textbox').inputValue()).toBe(original);
			expect(stored('subtitle')).toBe('Undo probe subtitle');
		} finally {
			sql(
				`UPDATE profiles SET headline = b.j->>'headline', subtitle = b.j->>'subtitle'
				 FROM (SELECT ${literal(before)}::json AS j) b WHERE id = 12`
			);
			sql(
				`DELETE FROM capability_edits WHERE profile_id = 12 AND id > ${lastEdit}
				 AND (previous ? 'profile.headline' OR previous ? 'profile.subtitle')`
			);
		}
	}, 90000);

	it('has a clock on the links of Basic Info', async () => {
		const page = b.page;
		const original = 'https://github.com/history-probe';
		const [[before]] = sql(
			`SELECT json_build_object('github', github_profile, 'linkedin', linkedin_profile) FROM profiles WHERE id = 12`
		);
		const [[lastEdit]] = sql(`SELECT coalesce(max(id), 0) FROM capability_edits`);
		sql(`UPDATE profiles SET github_profile = ${literal(original)} WHERE id = 12`);
		const stored = () =>
			sql(`SELECT coalesce(nullif(github_profile, ''), 'none') FROM profiles WHERE id = 12`)[0][0];

		try {
			await page.goto('/profile/edit');
			await page.waitForLoadState('networkidle');
			const github = page.locator('#github_profile');
			await github.click();
			await github.fill('https://github.com/zz');
			await expect.poll(stored, { timeout: 10000 }).toBe('https://github.com/zz');

			await page.getByRole('button', { name: 'Older versions of GitHub' }).click();
			const list = page.getByRole('dialog', { name: 'Older versions of GitHub' });
			await list.getByText(original).waitFor();
			if (process.env.SJS_E2E_SHOT) await page.screenshot({ path: process.env.SJS_E2E_SHOT });
			await list.getByRole('button', { name: 'Restore' }).first().click();
			await expect.poll(stored, { timeout: 10000 }).toBe(original);
			expect(await github.inputValue()).toBe(original);

			// What is no address stays in the box, and the link stays stored.
			await github.click();
			await github.fill('`');
			await github.blur();
			await page.getByText("so it isn't saved yet").waitFor();
			await page.waitForTimeout(1500);
			expect(stored()).toBe(original);
			expect(await github.inputValue()).toBe('`');
			if (process.env.SJS_E2E_SHOT) {
				await page.screenshot({ path: process.env.SJS_E2E_SHOT.replace('.png', '-wrong.png') });
			}

			// Its neighbour still saves, and leaves the box as it is.
			const linkedin = page.locator('#linkedin_profile');
			await linkedin.click();
			await linkedin.fill('linkedin.com/in/history-probe');
			await linkedin.blur();
			const neighbour = () => sql(`SELECT linkedin_profile FROM profiles WHERE id = 12`)[0][0];
			await expect
				.poll(neighbour, { timeout: 10000 })
				.toBe('https://linkedin.com/in/history-probe');
			expect(await github.inputValue()).toBe('`');

			await page.getByRole('button', { name: 'Put the saved one back' }).click();
			expect(await github.inputValue()).toBe(original);

			// Emptying one is a choice.
			await github.click();
			await github.fill('');
			await expect.poll(stored, { timeout: 10000 }).toBe('none');
		} finally {
			sql(`UPDATE profiles SET github_profile = ${literal(before)}::json->>'github',
				 linkedin_profile = ${literal(before)}::json->>'linkedin' WHERE id = 12`);
			sql(
				`DELETE FROM capability_edits WHERE profile_id = 12 AND id > ${lastEdit}
				 AND (previous ? 'github_profile' OR previous ? 'linkedin_profile')`
			);
		}
	}, 90000);
});
