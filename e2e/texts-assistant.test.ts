/**
 * Browser E2E for writing an answer with the assistant beside its page.
 *
 * What only a browser shows is the round trip: a button on the page opens the
 * chat and sends the request, and the version the turn adds appears on the page
 * by itself, also while something is being typed there. The assistant's reply is
 * stubbed, and the version it "wrote" is planted the way chat-text-versions.ts
 * leaves it, so nothing here calls a model.
 *
 * Prerequisites: dev stack up, test user seeded (see browser.test.ts).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'child_process';
import type { Locator } from 'patchright';
import { loginViaUI, useBrowser } from './browser';

const APP_ID = 16;
const PROFILE_ID = 12;
const PROBE = 'E2E assistant probe — safe to delete';

function sql(query: string): string {
	return execFileSync(
		'npx',
		[
			'dotenvx',
			'run',
			'--quiet',
			'--',
			'sh',
			'-c',
			'docker compose exec -T database psql -U ${SJS_DB_USER:-postgres} ' +
				'-d ${SJS_DB_DATABASE:-smartjobseeker} -t -A -q -v ON_ERROR_STOP=1'
		],
		{
			cwd: process.env.SJS_CLOUD_DIR || `${process.cwd()}/..`,
			encoding: 'utf-8',
			input: query
		}
	).trim();
}

describe('an answer written with the assistant', () => {
	const b = useBrowser();
	let id = 0;
	let path = '';
	let panel: Locator;
	const asked: { message: string; routeParams: Record<string, string> }[] = [];

	/** What a turn that wrote version `n` leaves behind. */
	function plantVersion(n: number) {
		sql(`
			INSERT INTO question_versions (question, content, source, ai_feedback, date_created)
				VALUES (${id}, 'Assistant text number ${n}.', 'ai_revision', 'Why ${n}.', now());
			INSERT INTO capability_edits (profile_id, source, capability, target, fields, previous)
				VALUES (${PROFILE_ID}, 'chat', 'add_question_version',
					'{"id": ${id}, "label": "probe"}', '{}', '{}');`);
	}

	beforeAll(async () => {
		id = Number(
			sql(`INSERT INTO application_questions (application_id, question, date_created)
				VALUES (${APP_ID}, '${PROBE}', now()) RETURNING id;`)
		);
		path = `/applications/${APP_ID}/texts/questions/${id}`;
		await loginViaUI(b.page);
		panel = b.page.getByRole('complementary', { name: 'Your AI assistant' });
		await b.page.route('**/api/ai/agent/conversations?*', (route) =>
			route.fulfill({ json: { success: true, conversations: [] } })
		);
		await b.page.route('**/api/ai/agent', (route) => {
			asked.push(route.request().postDataJSON());
			const n = asked.length;
			plantVersion(n);
			return route.fulfill({
				json: {
					success: true,
					reply: `Reply ${n}`,
					conversation_id: 1,
					message_id: n,
					proposals: [
						{
							id: n,
							capability: 'add_question_version',
							title: 'Add a version',
							rationale: `Why ${n}.`,
							target: { id, label: PROBE },
							changes: [],
							summary: '',
							applied_at: '2026-01-01T00:00:00Z',
							disposition: 'version',
							version: { label: `Version ${n}`, path }
						}
					]
				}
			});
		});
		await b.page.setViewportSize({ width: 1920, height: 1000 });
		await b.page.goto('/home');
		await b.page.evaluate(() => {
			localStorage.setItem('sjs:agentChat:layout', JSON.stringify({ mode: 'focus', width: 400 }));
			localStorage.removeItem('sjs:agentChat:pointer');
		});
	});

	afterAll(() => {
		if (!id) return;
		sql(`DELETE FROM capability_edits WHERE profile_id = ${PROFILE_ID}
				AND capability = 'add_question_version' AND (target->>'id')::int = ${id};
			DELETE FROM application_questions WHERE id = ${id} AND question = '${PROBE}';`);
	});

	const onPage = (text: string) => b.page.locator('main').getByText(text);

	it('drafts from the page: the chat opens beside it and the version appears', async () => {
		await b.page.goto(path);
		await b.page.waitForLoadState('networkidle');
		await b.page
			.getByRole('group', { name: 'With your assistant' })
			.getByRole('button', { name: 'Write a draft' })
			.click();

		await panel.getByText('Write a first draft of this answer.').waitFor();
		await onPage('Assistant text number 1.').waitFor();
		expect(asked[0].message).toBe('Write a first draft of this answer.');
		expect(asked[0].routeParams).toMatchObject({ qid: String(id) });

		// A receipt, not a card, and no link to a page that is on screen.
		await panel.getByText('Version 1 added').waitFor();
		expect(await panel.getByRole('button', { name: 'Apply' }).count()).toBe(0);
		expect(await panel.getByRole('button', { name: 'Show it' }).count()).toBe(0);
		// Its offer for an empty text is gone with the first version.
		expect(await b.page.getByRole('group', { name: 'With your assistant' }).count()).toBe(0);
	});

	it('links to the version when the chat covers the page', async () => {
		await panel.getByRole('button', { name: 'Focus on the chat' }).click();
		await panel.getByRole('button', { name: 'Show it' }).click();
		await onPage('Assistant text number 1.').waitFor();
		expect(await panel.isVisible()).toBe(true);
	});

	it('leaves alone what is being typed on the page', async () => {
		await b.page.getByRole('button', { name: /Write \/ paste my own version/i }).click();
		const own = b.page.locator('main [contenteditable="true"]').last();
		await own.fill('My own words so far');

		await b.page.getByPlaceholder('Ask your assistant…').fill('Make it shorter');
		await b.page.getByPlaceholder('Ask your assistant…').press('Enter');
		await panel.getByText('Version 2 added').waitFor();
		await b.page.waitForTimeout(1000);
		expect(await own.innerText()).toContain('My own words so far');

		await b.page
			.getByRole('button', { name: /^Cancel$/ })
			.first()
			.click();
		// It opens with its changes marked, which splits its text up.
		await b.page.locator('main').getByText('Version 2').first().waitFor();
		await b.page.getByRole('button', { name: 'Hide changes' }).first().waitFor();
	});

	it('asks for a review of the latest version', async () => {
		await b.page.getByRole('button', { name: 'Review with assistant' }).click();
		await panel.getByText('Review the latest version of this answer').waitFor();
		await expect.poll(() => asked.length).toBe(3);
	});
});
