/**
 * Browser E2E: an application's status is edited on its track. A step opens
 * under the track with what belongs to it, and saving it moves or corrects the
 * application.
 *
 * Self-contained: it adds one application and deletes it.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loginViaUI, useBrowser } from './browser';
import { sql } from './db';

/** The test user's seeded application, for the profile it is on. */
const APP_ID = 16;

describe('the status track of an application', () => {
	const b = useBrowser();
	let id = 0;

	const stored = () => {
		const [status, step, rounds] = sql(
			`SELECT status, coalesce(status_step, ''), coalesce(interview_rounds, '[]') FROM applications WHERE id = ${id}`
		)[0];
		return { status, step, rounds: JSON.parse(rounds) as Record<string, string | null>[] };
	};
	const track = () => b.page.getByRole('list', { name: 'Where this application stands' });
	const open = async (step: RegExp, title: string) => {
		await track().getByRole('button', { name: step }).click();
		const panel = b.page.getByRole('form', { name: title, exact: true });
		await panel.waitFor();
		return panel;
	};
	const press = async (panel: Awaited<ReturnType<typeof open>>, name: string) => {
		await panel.getByRole('button', { name, exact: true }).click();
		await panel.waitFor({ state: 'detached' });
	};

	beforeAll(async () => {
		id = Number(
			sql(`INSERT INTO applications (profile_id, status, status_step)
				SELECT profile_id, 'applying', 'Preparing' FROM applications WHERE id = ${APP_ID}
				RETURNING id`)[0][0]
		);
		await loginViaUI(b.page);
		await b.page.goto(`/applications/${id}`, { waitUntil: 'networkidle' });
	});

	afterAll(() => {
		if (id) sql(`DELETE FROM applications WHERE id = ${id}`);
	});

	it('sets the stage of the step it is at', async () => {
		const panel = await open(/^Applying/, 'Application');
		await panel.getByLabel('Stage').selectOption('Applied');
		await press(panel, 'Save');
		expect(stored()).toMatchObject({ status: 'applying', step: 'Applied' });
	});

	it('adds the first round, and the next one', async () => {
		let panel = await open(/^Interviews/, 'Round 1');
		await panel.getByLabel('Kind').selectOption('Intro');
		await panel.getByLabel('Date').fill('2026-01-05');
		await press(panel, 'Add round');
		panel = await open(/^Next round/, 'Round 2');
		await panel.getByLabel('With').fill('Robin (CTO)');
		await press(panel, 'Add round');
		const { status, rounds } = stored();
		expect(status).toBe('interviewing');
		expect(rounds.map((r) => [r.kind, r.date, r.with])).toEqual([
			['Intro', '2026-01-05', null],
			[null, null, 'Robin (CTO)']
		]);
	});

	it('corrects one round and leaves the other alone', async () => {
		const panel = await open(/^Round 1/, 'Round 1');
		await panel.getByLabel('Date').fill('2026-01-06');
		await press(panel, 'Save');
		expect(stored().rounds.map((r) => r.date)).toEqual(['2026-01-06', null]);
	});

	it('removes a round only after asking', async () => {
		const panel = await open(/^Round 2/, 'Round 2');
		await panel.getByRole('button', { name: 'Remove', exact: true }).click();
		expect(stored().rounds).toHaveLength(2);
		await press(panel, 'Remove');
		expect(stored().rounds).toHaveLength(1);
	});

	it('moves on to the offer and back to the interviews', async () => {
		let panel = await open(/^Offer/, 'Offer');
		await press(panel, 'Move to here');
		expect(stored()).toMatchObject({ status: 'negotiating', step: 'Offer received' });
		panel = await open(/^Round 1/, 'Round 1');
		await press(panel, 'Move back to here');
		expect(stored()).toMatchObject({ status: 'interviewing', step: '' });
	});

	it('changes which ending it was', async () => {
		await b.page.getByRole('button', { name: 'Not selected', exact: true }).click();
		const panel = await open(/^Not selected/, 'Result');
		await panel.getByRole('button', { name: 'Position closed' }).click();
		await press(panel, 'Save');
		expect(stored()).toMatchObject({ status: 'position_closed' });
	});

	it('says that going back to applying drops the rounds', async () => {
		const panel = await open(/^Applied/, 'Application');
		expect(await panel.innerText()).toContain('removes the interview round');
		await press(panel, 'Move back to here');
		expect(stored()).toMatchObject({ status: 'applying', step: 'Applied', rounds: [] });
	});
});
