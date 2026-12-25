/**
 * Browser E2E: what the user typed is still there after something else changed
 * beside it. The rules are in follow-stored.test.ts and entity-versions.test.ts;
 * this is the same through the real forms and the real database.
 *
 * Self-contained: it writes one post and one question and deletes them.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { sql } from './db';

/** The test user's seeded application. */
const APP_ID = 16;
const PROBE = 'E2E typed text probe, safe to delete';

describe('text the user typed', () => {
	const browser = useBrowser();
	let postId = 0;
	let questionId = 0;

	beforeAll(async () => {
		postId = Number(
			sql(`INSERT INTO posts (profile_id, slug, title, content)
				SELECT profile_id, 'e2e-typed-text-probe', '${PROBE}', 'Body.'
				FROM applications WHERE id = ${APP_ID} RETURNING id`)[0][0]
		);
		questionId = Number(
			sql(`INSERT INTO application_questions (application_id, question, answer, date_created)
				VALUES (${APP_ID}, '${PROBE}', 'I typed this.', now()) RETURNING id`)[0][0]
		);
		sql(`INSERT INTO question_versions (question, source, ai_feedback, user_request)
			VALUES (${questionId}, 'ai_advice', 'Lead with the migration.', 'Any advice?')`);
		await loginViaUI(browser.page);
	});

	afterAll(() => {
		if (postId) sql(`DELETE FROM posts WHERE id = ${postId}`);
		if (questionId) sql(`DELETE FROM application_questions WHERE id = ${questionId}`);
	});

	it('stays in a post’s details when its title changes, and after a save', async () => {
		const { page } = browser;
		await page.goto(`/profile/posts/${postId}`, { waitUntil: 'networkidle' });
		await page.locator('#post-summary').fill('Half a summary');

		sql(`UPDATE posts SET title = '${PROBE} 2' WHERE id = ${postId}`);
		await page.getByRole('button', { name: 'Publish', exact: true }).click();
		await expect.poll(() => page.locator('#post-title').inputValue()).toBe(`${PROBE} 2`);
		expect(await page.locator('#post-summary').inputValue()).toBe('Half a summary');

		const summary = () => sql(`SELECT summary FROM posts WHERE id = ${postId}`)[0][0];
		const save = async () => {
			const answered = page.waitForResponse((r) => r.url().includes('/saveDetails'));
			await page.getByRole('button', { name: 'Save details' }).click();
			await answered;
			await page.waitForLoadState('networkidle');
		};
		await save();
		await expect.poll(summary).toBe('Half a summary');
		// A second save changes nothing, and must not empty the fields either.
		await save();
		expect(await page.locator('#post-title').inputValue()).toBe(`${PROBE} 2`);
		expect(await page.locator('#post-summary').inputValue()).toBe('Half a summary');
		expect(summary()).toBe('Half a summary');
	});

	it('stays when advice from before its first version is deleted', async () => {
		const { page } = browser;
		const trail = () =>
			sql(`SELECT source, coalesce(content, '') FROM question_versions
				WHERE question = ${questionId} ORDER BY id`);
		await page.goto(`/applications/${APP_ID}/texts/questions/${questionId}`, {
			waitUntil: 'networkidle'
		});
		await page.getByRole('button', { name: 'Write my own' }).click();
		await page.locator('[contenteditable="true"]').fill('A second try.');
		await page.getByRole('button', { name: 'Save my version' }).click();
		await expect.poll(trail).toEqual([
			['manual_edit', 'I typed this.'],
			['ai_advice', ''],
			['manual_edit', 'A second try.']
		]);

		const expand = page.getByRole('button', { name: /Show full conversation/ });
		if (await expand.count()) await expand.click();
		await page.getByRole('button', { name: 'Delete turn' }).first().click();
		await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
		await expect.poll(trail).toEqual([['manual_edit', 'I typed this.']]);
		expect(sql(`SELECT answer FROM application_questions WHERE id = ${questionId}`)[0][0]).toBe(
			'I typed this.'
		);
	});
});
