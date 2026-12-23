/**
 * Browser E2E for the composer under a text's versions.
 *
 * It comes in two forms. A letter's and an answer's is written with the
 * assistant (texts-assistant.test.ts has the round trip), so what the page
 * itself holds is your own version, the inline edit and the way to the chat.
 * The other texts, a cheat sheet here, still message the AI from the page:
 * deliberately the same widget before an AI thread exists and after it, where
 * only the button row differs, so what is worth testing is that it switches on
 * the right signal. "Write a draft" / "Get advice" are the pre-thread signal:
 * once a thread exists they disappear and only "Send to AI" remains.
 *
 * Nothing here triggers a real generation: clicking a starter chip or Send
 * would spend credits and real tokens on every run, and the model's behaviour
 * is covered by `npm run llm:smoke` instead. This asserts the UI states around
 * those buttons, which is what a browser can check cheaply.
 *
 * Prerequisites: dev stack up, test user seeded (see browser.test.ts).
 *
 * Run: npm run test:e2e
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execSync } from 'child_process';
import { unlinkSync, writeFileSync } from 'fs';
import { loginViaUI, useBrowser } from './browser';

/** The test user's seeded application, which already has one of each text. */
const APP_ID = 16;
const PROFILE_ID = 12;
const PROBE = 'E2E composer probe — safe to delete';
const EDIT_PROBE = 'E2E inline-edit probe — safe to delete';
const DELETE_PROBE = 'E2E delete probe — safe to delete';

/**
 * Run SQL against the dev database.
 *
 * Used by the delete suite to plant one advice turn. That state — a version row
 * with feedback but no content — is only reachable through a real generation,
 * and this file deliberately spends no tokens (see the header), so the row is
 * seeded instead. Everything the test then asserts still goes through the UI
 * and the real form actions. Piped from a file because the statements carry
 * quotes of their own.
 */
function sql(query: string): string {
	const file = `/tmp/sjs-e2e-${Date.now()}-${Math.random().toString(36).slice(2)}.sql`;
	writeFileSync(file, query);
	try {
		return execSync(
			`npx dotenvx run --quiet -- sh -c 'docker compose exec -T database ` +
				`psql -U \${SJS_DB_USER:-postgres} -d \${SJS_DB_DATABASE:-smartjobseeker} -t -A' < ${file}`,
			{
				cwd: process.env.SJS_CLOUD_DIR || `${process.cwd()}/..`,
				encoding: 'utf-8',
				shell: '/bin/bash'
			}
		).trim();
	} finally {
		unlinkSync(file);
	}
}

describe('texts composer — a cheat sheet', () => {
	const b = useBrowser();
	let sheet = 0;

	beforeAll(async () => {
		sheet = Number(
			sql(
				`INSERT INTO cheat_sheets (profile_id, title, content) ` +
					`VALUES (${PROFILE_ID}, '${PROBE}', '') RETURNING id`
			).split('\n')[0]
		);
		expect(sheet).toBeGreaterThan(0);
		await loginViaUI(b.page);
	});

	afterAll(() => {
		if (sheet) sql(`DELETE FROM cheat_sheets WHERE id = ${sheet} AND title = '${PROBE}'`);
	});

	it('offers the starter chips alongside the unified send', async () => {
		await b.page.goto(`/profile/cheat-sheets/${sheet}`);
		await b.page.waitForLoadState('networkidle');

		// Pre-thread only: these are what disappear once a conversation exists.
		expect(await b.page.getByRole('button', { name: 'Write a draft' }).isVisible()).toBe(true);
		expect(await b.page.getByRole('button', { name: 'Get advice' }).isVisible()).toBe(true);
		// In autoMode the same Send drives the first turn as well as followups.
		expect(await b.page.getByRole('button', { name: 'Send to AI' }).isVisible()).toBe(true);
	});

	it('invites an optional brief for that first turn', async () => {
		const composer = b.page.locator('textarea').last();
		expect(await composer.isVisible()).toBe(true);

		const placeholder = await composer.getAttribute('placeholder');
		// Optional is the point: leaving it blank must stay an obvious path.
		expect(placeholder).toMatch(/leave blank/i);
		expect(placeholder).toMatch(/ask for a draft|ask a question/i);

		// A brief is accepted, and typing one must not send anything on its own —
		// the turn is still unstarted, which the starter chips prove.
		await composer.fill('Keep it under 100 words.');
		expect(await composer.inputValue()).toBe('Keep it under 100 words.');
		expect(await b.page.getByRole('button', { name: 'Write a draft' }).isVisible()).toBe(true);
	});

	it('grows the brief box with the text and caps it', async () => {
		// The composer is an AutoGrowTextarea, like the assistant input: a long
		// brief must not be typed into a three-line slot. jsdom can't measure
		// this (scrollHeight is 0 there), so a browser is the only place it can
		// be checked — see autogrow-textarea.test.ts for the component's own
		// coverage. Nothing here sends: the box is filled and then cleared.
		const composer = b.page.locator('textarea').last();
		const height = () => composer.evaluate((el: HTMLTextAreaElement) => el.clientHeight);
		const overflow = () => composer.evaluate((el: HTMLTextAreaElement) => el.style.overflowY);

		await composer.fill('one line');
		const minimum = await height();
		expect(await overflow()).toBe('hidden');

		await composer.fill(Array.from({ length: 6 }, (_, i) => `line ${i}`).join('\n'));
		expect(await height()).toBeGreaterThan(minimum);
		expect(await overflow()).toBe('hidden');

		// maxRows={12}: past that it scrolls rather than eating the page.
		await composer.fill(Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n'));
		const capped = await height();
		expect(await overflow()).toBe('auto');

		// And it shrinks back, rather than keeping the height it grew to.
		await composer.fill('');
		expect(await height()).toBeLessThan(capped);
		expect(await height()).toBe(minimum);
	});

	it('keeps writing your own version one click away', async () => {
		const own = b.page.getByRole('button', {
			name: /Write \/ paste my own version/i
		});
		expect(await own.isVisible()).toBe(true);

		await own.click();
		expect(await b.page.getByText('Your own version').isVisible()).toBe(true);
		expect(await b.page.getByRole('button', { name: /Save my version/i }).isVisible()).toBe(true);
		expect(await b.page.getByRole('button', { name: /Save & AI review/i }).isVisible()).toBe(true);

		await b.page
			.getByRole('button', { name: /^Cancel$/ })
			.first()
			.click();
		expect(await b.page.getByText('Your own version').count()).toBe(0);
	});

	it('switches to a followup message once a thread exists', async () => {
		sql(`UPDATE cheat_sheets SET ai_chat_id = (SELECT max(id) FROM ai_chats) WHERE id = ${sheet}`);
		await b.page.reload();
		await b.page.waitForLoadState('networkidle');

		expect(await b.page.getByRole('button', { name: 'Send to AI' }).isVisible()).toBe(true);
		expect(await b.page.getByRole('button', { name: 'Write a draft' }).count()).toBe(0);
		expect(await b.page.getByRole('button', { name: 'Get advice' }).count()).toBe(0);

		const composer = b.page.locator('textarea').last();
		expect(await composer.getAttribute('placeholder')).toMatch(/message the ai/i);

		// Same escape hatch, same wording, mid-conversation.
		expect(
			await b.page.getByRole('button', { name: /Write \/ paste my own version/i }).isVisible()
		).toBe(true);
	});
});

describe('texts composer — editing a version inline', () => {
	const b = useBrowser();

	// One word apart: the kind of small change that used to open as a diff by
	// itself, on top of a save that opened it whatever the size. A version now
	// opens as its text, so either coming back fails the last check below.
	const V1 = 'Version one, typed by hand so this probe never spends a token.';
	const V2 = 'Version two, typed by hand so this probe never spends a token.';

	it('writes a first version by hand', async () => {
		await loginViaUI(b.page);
		await b.page.goto(`/applications/${APP_ID}/texts`);
		await b.page.waitForLoadState('networkidle');

		await b.page.getByRole('button', { name: /^Add$/ }).first().click();
		await b.page.getByRole('button', { name: /Application Question/i }).click();
		await b.page.locator('#new-question').fill(EDIT_PROBE);
		await b.page.getByRole('button', { name: /Add & open editor/i }).click();

		await b.page.waitForURL('**/texts/questions/**', { timeout: 10000 });

		// Through the composer rather than the AI, so this costs nothing to run.
		await b.page.getByRole('button', { name: /Write \/ paste my own version/i }).click();
		await b.page.locator('[contenteditable="true"]').last().fill(V1);
		await b.page.getByRole('button', { name: /Save my version/i }).click();
		await b.page.waitForLoadState('networkidle');

		// Waited for, not snapshotted: `isVisible()` does not retry, and the
		// network goes idle a beat before the saved version is rendered.
		await b.page
			.getByText(/Version 1/)
			.first()
			.waitFor({ state: 'visible' });
	});

	it('says which version the edit will be saved as', async () => {
		await b.page
			.getByRole('button', { name: /^Edit$/ })
			.first()
			.click();

		// Unchanged content records no version, so nothing promises one yet.
		expect(await b.page.getByRole('button', { name: /^Save$/ }).isVisible()).toBe(true);
		expect(await b.page.getByRole('button', { name: /Save as version/ }).count()).toBe(0);

		await b.page.locator('[contenteditable="true"]').first().fill(V2);

		// The whole point: an inline edit appends, and says so before you commit it.
		expect(await b.page.getByRole('button', { name: /Save as version 2/ }).isVisible()).toBe(true);
		expect(await b.page.getByText(/Saves as version 2/).isVisible()).toBe(true);
		expect(await b.page.getByRole('button', { name: /^Save$/ }).count()).toBe(0);

		// The one-step review reaches the inline editor, not just the composer.
		expect(
			await b.page.getByRole('button', { name: 'Save & review with assistant' }).isVisible()
		).toBe(true);
	});

	it('keeps the edited version and shows it as text, with the diff a click away', async () => {
		await b.page.getByRole('button', { name: /Save as version 2/ }).click();
		await b.page.waitForLoadState('networkidle');

		// Version 1 survived the edit; it is behind the collapse bar, not gone.
		// Waited for, for the same reason as the first version above.
		await b.page
			.getByRole('button', { name: /Show full conversation/ })
			.waitFor({ state: 'visible' });

		// Nothing opened the diff, and "Show changes" does.
		expect(await b.page.getByRole('button', { name: /Hide changes/i }).count()).toBe(0);
		await b.page
			.getByRole('button', { name: /Show changes/i })
			.first()
			.click();
		expect(
			await b.page
				.getByRole('button', { name: /Hide changes/i })
				.first()
				.isVisible()
		).toBe(true);
	});

	it('removes the probe question', async () => {
		await b.page.goto(`/applications/${APP_ID}/texts`);
		await b.page.waitForLoadState('networkidle');

		await b.page
			.locator('div', { has: b.page.locator('a', { hasText: EDIT_PROBE }) })
			.last()
			.getByLabel('Delete question')
			.click();
		await b.page.getByRole('button', { name: /^Confirm$/ }).click();
		await b.page.waitForLoadState('networkidle');

		expect(await b.page.getByText(EDIT_PROBE).count()).toBe(0);
	});
});

/**
 * Deleting is how you back out of a turn, so it has to reach every part of one.
 * It used to sit on the latest *version* only, which left an advice turn — the
 * common "ask a question first" opener — with no affordance at all: no version,
 * so no box, so no delete.
 */
describe('texts composer — deleting a turn', () => {
	const b = useBrowser();

	const V1 = 'Delete probe version one, typed by hand so this spends no token.';
	const V2 = 'Delete probe version two, worded nothing like the first one was.';
	let questionId = 0;

	it('writes two versions by hand', async () => {
		await loginViaUI(b.page);
		await b.page.goto(`/applications/${APP_ID}/texts`);
		await b.page.waitForLoadState('networkidle');

		await b.page.getByRole('button', { name: /^Add$/ }).first().click();
		await b.page.getByRole('button', { name: /Application Question/i }).click();
		await b.page.locator('#new-question').fill(DELETE_PROBE);
		await b.page.getByRole('button', { name: /Add & open editor/i }).click();
		await b.page.waitForURL('**/texts/questions/**', { timeout: 10000 });
		questionId = Number(b.page.url().split('/').pop());
		expect(questionId).toBeGreaterThan(0);

		for (const version of [V1, V2]) {
			await b.page.getByRole('button', { name: /Write \/ paste my own version/i }).click();
			await b.page.locator('[contenteditable="true"]').last().fill(version);
			await b.page.getByRole('button', { name: /Save my version/i }).click();
			await b.page.waitForLoadState('networkidle');
			await b.page.waitForTimeout(400);
		}

		expect(sql(`SELECT count(*) FROM question_versions WHERE question = ${questionId}`)).toBe('2');
		expect(sql(`SELECT answer FROM application_questions WHERE id = ${questionId}`)).toBe(V2);
	});

	it('asks before dropping a version, and rewinds the answer with it', async () => {
		await b.page.reload();
		await b.page.waitForLoadState('networkidle');

		await b.page.getByRole('button', { name: 'Delete version' }).click();
		// A version is going, so it says so rather than acting on the click.
		expect(await b.page.getByText(/removes 1 version/i).isVisible()).toBe(true);
		await b.page.getByRole('button', { name: /^Delete$/ }).click();
		await b.page.waitForLoadState('networkidle');
		await b.page.waitForTimeout(600);

		expect(sql(`SELECT count(*) FROM question_versions WHERE question = ${questionId}`)).toBe('1');
		// The committed answer must not keep showing text the trail no longer has.
		expect(sql(`SELECT answer FROM application_questions WHERE id = ${questionId}`)).toBe(V1);
	});

	it('offers a way out of an advice turn that produced no version', async () => {
		sql(
			`INSERT INTO question_versions (question, content, source, ai_feedback, user_request) ` +
				`VALUES (${questionId}, NULL, 'ai_advice', 'Lead with the migration.', 'What should I emphasize?')`
		);
		sql(`UPDATE application_questions SET ai_chat_id = 1 WHERE id = ${questionId}`);
		await b.page.reload();
		await b.page.waitForLoadState('networkidle');

		// The review button follows the latest *version*, not the last entry, so
		// asking a question after a draft does not take it away…
		expect(await b.page.getByRole('button', { name: 'Review with assistant' }).isVisible()).toBe(
			true
		);
		// …and the turn can go as a whole. Its message is not kept to send again:
		// the assistant is asked in the chat.
		expect(await b.page.getByRole('button', { name: 'Delete response' }).count()).toBe(0);
		await b.page.getByRole('button', { name: 'Delete turn' }).click();
		await b.page.waitForLoadState('networkidle');
		await b.page.waitForTimeout(600);

		// Nothing followed it and it held no version, so it went on one click.
		expect(sql(`SELECT count(*) FROM question_versions WHERE question = ${questionId}`)).toBe('1');
		// Thread pointer cleared with it.
		expect(sql(`SELECT ai_chat_id FROM application_questions WHERE id = ${questionId}`)).toBe('');
		expect(await b.page.getByRole('button', { name: 'Ask for changes' }).isVisible()).toBe(true);
	});

	it('removes the probe question', async () => {
		await b.page.goto(`/applications/${APP_ID}/texts`);
		await b.page.waitForLoadState('networkidle');

		await b.page
			.locator('div', { has: b.page.locator('a', { hasText: DELETE_PROBE }) })
			.last()
			.getByLabel('Delete question')
			.click();
		await b.page.getByRole('button', { name: /^Confirm$/ }).click();
		await b.page.waitForLoadState('networkidle');

		expect(await b.page.getByText(DELETE_PROBE).count()).toBe(0);
	});
});
