/**
 * Browser E2E: an application's status is edited on its track. The step it
 * is at shows below the track with the ways on from there, and another step shows
 * there when it is picked.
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
		return { status, step, rounds: JSON.parse(rounds) as Record<string, unknown>[] };
	};
	const track = () => b.page.getByRole('list', { name: 'Where this application stands' });
	const open = async (step: RegExp, title: string) => {
		await track().getByRole('button', { name: step }).click();
		const panel = b.page.getByRole('form', { name: title, exact: true });
		await panel.waitFor();
		return panel;
	};
	/** What is below the track without picking anything. */
	const at = async (title: string) => {
		const panel = b.page.getByRole('form', { name: title, exact: true });
		await panel.waitFor();
		return panel;
	};
	const step = (name: RegExp) => track().getByRole('button', { name }).innerText();
	const press = async (panel: Awaited<ReturnType<typeof open>>, name: string) => {
		const button = panel.getByRole('button', { name, exact: true });
		await button.click();
		// What was saved is no longer offered. The panel itself can stay.
		await button.waitFor({ state: 'detached' });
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

	it('marks it as applied, and goes on to the first interview', async () => {
		await press(await at('Preparing'), 'Done');
		expect(stored()).toMatchObject({ status: 'applying', step: 'Applied' });
		await press(await at('Applied'), 'Invited to an interview');
		await (await at('Add a round')).getByRole('button', { name: 'Close' }).click();
		await at('Applied');
	});

	it('fills in the day they applied, which can be put right', async () => {
		const appliedOn = () =>
			sql(
				`SELECT coalesce(application_sent_date::text, 'none') FROM applications WHERE id = ${id}`
			)[0][0];
		const panel = await at('Applied');
		expect(appliedOn()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		await panel.getByRole('button', { name: 'Edit' }).click();
		await panel.getByLabel('The day you applied').fill('2026-01-05');
		await press(panel, 'Save');
		await panel.getByText('Applied on Jan 5, 2026').waitFor();
		expect(appliedOn()).toBe('2026-01-05');

		await press(panel, 'Not sent yet after all');
		await panel.getByText('removes the day you applied, Jan 5, 2026').waitFor();
		expect(appliedOn()).toBe('2026-01-05');
		await press(panel, 'Not sent yet');
		expect(appliedOn()).toBe('none');
		await press(await at('Preparing'), 'Done');
	});

	it('plans rounds ahead with only a kind, and stays at the first', async () => {
		let panel = await open(/^Interviews/, 'Add a round');
		expect(await panel.getByLabel('Date').count()).toBe(0);
		expect(await panel.getByRole('button', { name: '+ Date, time, who' }).count()).toBe(1);
		await panel.getByRole('button', { name: 'Intro call' }).click();
		await press(panel, 'Add round');
		for (const kind of ['Technical interview', 'Team interview']) {
			panel = await open(/^Add round/, 'Add a round');
			await panel.getByRole('button', { name: kind }).click();
			await press(panel, 'Add round');
		}
		expect(stored().rounds.map((r) => [r.kind, !!r.current])).toEqual([
			['Intro', true],
			['Technical', false],
			['Team', false]
		]);
		expect(await step(/^Intro call/)).toContain('(current)');
	});

	it('says a round is done, and goes on to the next', async () => {
		const panel = await at('Intro call');
		await panel.getByRole('button', { name: "It's done" }).click();
		await panel.getByText('Awaiting result').waitFor();
		await press(panel, 'On to Technical interview');
		await at('Technical interview');
		expect(await step(/^Technical interview/)).toContain('(current)');
		expect(await step(/^Intro call/)).toContain('(done)');
	});

	it('says which round they are at now', async () => {
		await press(await open(/^Team interview/, 'Team interview'), "I'm at this round now");
		expect(await step(/^Team interview/)).toContain('(current)');
		await press(await at('Team interview'), 'Back to Technical interview');
		await (
			await at('Technical interview')
		)
			.getByRole('button', { name: "I'm at this round now" })
			.click();
		await b.page.getByRole('button', { name: 'Set a date' }).waitFor();
		expect(await step(/^Technical interview/)).toContain('(current)');
	});

	it('takes a date for a round, and leaves the others alone', async () => {
		const panel = await at('Technical interview');
		await panel.getByRole('button', { name: 'Set a date' }).click();
		await panel.getByLabel('Date').fill('2090-01-06');
		await panel.getByRole('button', { name: 'Save', exact: true }).click();
		await panel.getByText('Scheduled for Fri, Jan 6').waitFor();
		expect(stored().rounds.map((r) => r.date)).toEqual([null, '2090-01-06', null]);
	});

	it('removes a round only after asking', async () => {
		const panel = await open(/^Team interview/, 'Team interview');
		await panel.getByRole('button', { name: 'Edit' }).click();
		await panel.getByRole('button', { name: 'Remove round' }).click();
		expect(stored().rounds).toHaveLength(3);
		await press(panel, 'Remove');
		expect(stored().rounds).toHaveLength(2);
	});

	it('moves on to the offer and back to a round', async () => {
		let panel = await open(/^Offer/, 'Offer');
		await press(panel, 'Move to here');
		expect(stored()).toMatchObject({ status: 'negotiating', step: 'Offer received' });
		panel = await open(/^Intro call/, 'Intro call');
		await press(panel, 'Move back to here');
		expect(stored()).toMatchObject({ status: 'interviewing', step: '' });
		expect(stored().rounds.map((r) => !!r.current)).toEqual([true, false]);
	});

	it('is snoozed from the step it is at, and brought back', async () => {
		const panel = await at('Intro call');
		await panel.getByRole('button', { name: 'Snooze' }).click();
		await panel.waitFor({ state: 'detached' });
		await b.page.getByRole('button', { name: '1 week' }).click();
		await b.page.getByRole('button', { name: 'Snooze', exact: true }).click();
		await b.page.getByText('Snoozed until').waitFor();
		await panel.waitFor();
		expect(await panel.getByRole('button', { name: 'Snooze' }).count()).toBe(0);
		await b.page.getByRole('button', { name: 'Resume now' }).click();
		await b.page.getByText('Snoozed until').waitFor({ state: 'detached' });
	});

	it('ends from the step it is at, and only from there', async () => {
		let panel = await open(/^Technical interview/, 'Technical interview');
		expect(await panel.getByRole('button', { name: 'Not selected' }).count()).toBe(0);
		panel = await open(/^Intro call/, 'Intro call');
		await press(panel, 'Not selected');
		expect(stored()).toMatchObject({ status: 'rejected' });
	});

	it('changes which ending it was', async () => {
		const panel = await at('This one is over');
		await panel.getByRole('button', { name: 'Edit' }).click();
		await panel.getByRole('button', { name: 'Position closed' }).click();
		await panel.getByRole('button', { name: 'Save', exact: true }).click();
		await panel.getByRole('button', { name: 'Edit' }).waitFor();
		expect(stored()).toMatchObject({ status: 'position_closed' });
	});

	it('says that going back to applying drops the rounds', async () => {
		const panel = await open(/^Applied/, 'Applied');
		expect(await panel.innerText()).toContain('removes the 2 interview rounds');
		await press(panel, 'Move back to here');
		expect(stored()).toMatchObject({ status: 'applying', step: 'Applied', rounds: [] });
	});

	it('leaves the focus where it went while a save was on its way', async () => {
		await b.page.route(/updateStatus/, async (route) => {
			await new Promise((done) => setTimeout(done, 500));
			await route.continue();
		});
		const panel = await at('Applied');
		await panel.getByRole('button', { name: 'Not sent yet after all' }).click();
		const elsewhere = track().getByRole('button').last();
		await elsewhere.focus();
		await at('Preparing');
		// SvelteKit moves it a moment after the page is new.
		await b.page.waitForTimeout(300);
		expect(await elsewhere.evaluate((node) => node === document.activeElement)).toBe(true);
		await b.page.unroute(/updateStatus/);
	});
});
