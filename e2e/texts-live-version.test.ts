/**
 * Browser E2E for a version a connected app writes while a text is open.
 *
 * Nothing pushes it to the page: the page asks `/api/live` every few seconds and
 * reloads when the stamp moves (`reloadOnAppliedChange`). The app's write is the
 * two rows it leaves, a version and its line in the changes log, so this needs no
 * key and no model.
 *
 * Prerequisites: dev stack up, test user seeded (see browser.test.ts).
 *
 * Run: npm run test:e2e
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { literal, sql } from './db';

/** The test user's seeded profile and application. */
const PROFILE_ID = 12;
const APP_ID = 16;
const PROBE = 'E2E live version probe, safe to delete';
/** A poll is every 4 seconds while such a page is open; the reload comes on top. */
const ARRIVES = { state: 'visible', timeout: 15_000 } as const;

describe('a version written by a connected app', () => {
	const b = useBrowser();
	let question = 0;

	function appWrites(content: string) {
		const [[version]] = sql(
			`INSERT INTO question_versions (question, content, source, waiting, undecided)
			 VALUES (${question}, ${literal(content)}, 'agent_revision', true, true) RETURNING id`
		);
		const target = JSON.stringify({ id: question, version: Number(version), label: PROBE });
		sql(
			`INSERT INTO capability_edits (profile_id, source, capability, target, fields, previous)
			 VALUES (${PROFILE_ID}, 'mcp', 'add_question_version', ${literal(target)}, '{}', '{}')`
		);
	}

	/** Open a page and let it ask once: the first answer is what later ones differ from. */
	async function open(path: string) {
		const asked = b.page.waitForResponse((response) => response.url().endsWith('/api/live'));
		await b.page.goto(path);
		await asked;
		await b.page.waitForLoadState('networkidle');
	}

	beforeAll(() => {
		question = Number(
			sql(
				`INSERT INTO application_questions (application_id, question, answer)
				 VALUES (${APP_ID}, ${literal(PROBE)}, 'I led a team of four.') RETURNING id`
			)[0][0]
		);
		sql(
			`INSERT INTO question_versions (question, content, source, final)
			 VALUES (${question}, 'I led a team of four.', 'manual_edit', true)`
		);
	});

	afterAll(() => {
		if (!question) return;
		sql(
			`DELETE FROM capability_edits WHERE profile_id = ${PROFILE_ID} AND source = 'mcp'
			 AND target->>'label' = ${literal(PROBE)}`
		);
		sql(`DELETE FROM application_questions WHERE id = ${question}`);
	});

	it('appears on the page of the text', async () => {
		await loginViaUI(b.page);
		await open(`/applications/${APP_ID}/texts/questions/${question}`);
		appWrites('I led a team of six.');
		await b.page.getByText('A connected app wrote version 2.').waitFor(ARRIVES);
	});

	it('appears beside an edit, and leaves what is typed and the caret alone', async () => {
		await b.page
			.getByRole('button', { name: /^Edit$/ })
			.first()
			.click();
		const editor = b.page.locator('[contenteditable="true"]').first();
		await editor.fill('I led a team');
		appWrites('I led a team of seven.');
		await b.page.getByText('A connected app wrote version 3.').waitFor(ARRIVES);

		await b.page.keyboard.type(' of nine.');
		expect(await editor.textContent()).toBe('I led a team of nine.');
		// The number it gets, now that there is one more.
		await b.page.getByRole('button', { name: 'Save as version 4' }).click();
		await b.page.getByText(/Version 1 was final\. Your answer is version 4 now/).waitFor(ARRIVES);
	});

	it('leaves an edit of the newest version alone too', async () => {
		await b.page.getByRole('button', { name: /^Edit$/ }).click();
		const editor = b.page.locator('[contenteditable="true"]').first();
		await editor.fill('I led a team');
		appWrites('I led a team of eight.');
		await b.page.getByText('A connected app wrote version 5.').waitFor(ARRIVES);

		await b.page.keyboard.type(' of twelve.');
		expect(await editor.textContent()).toBe('I led a team of twelve.');
	});

	it('changes the list of texts', async () => {
		await open(`/applications/${APP_ID}/texts`);
		// What a version leaves on the list is its text on an empty answer.
		sql(
			`UPDATE application_questions SET question = ${literal(`${PROBE}, renamed`)} WHERE id = ${question}`
		);
		appWrites('I led a team of ten.');
		await b.page.getByText(`${PROBE}, renamed`).first().waitFor(ARRIVES);
	});
});
