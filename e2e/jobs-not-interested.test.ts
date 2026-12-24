/**
 * Browser E2E — a job marked Not interested leaves the list, the list says so,
 * and scrolling on after marking some skips none. A saved one counts on Overview.
 *
 * The scrolling is what needs a browser: a marked job stays on the page,
 * greyed, while the server already leaves it out, and only the page knows how
 * many of the jobs it shows are like that.
 *
 * It makes its own jobs, with a word in the title no other job has, and deletes
 * them; the marks go with them.
 *
 * Prerequisites: dev stack running, test user seeded (see browser.test.ts).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'patchright';
import { loginViaUI, useBrowser } from './browser';
import { sql } from './db';

const WORD = 'zqmarkprobe';
/** More than one page of the list (JOB_LIST_PAGE_SIZE is 20). */
const COUNT = 26;

async function open(page: Page, path: string) {
	await page.goto(path);
	await page.waitForLoadState('networkidle');
}

const cards = (page: Page) => page.locator('main [data-job-id]');

/** The numbers in the titles of the jobs on the page, in order. */
async function shown(page: Page): Promise<number[]> {
	const text = await cards(page).allInnerTexts();
	return text.map((t) => Number(t.match(new RegExp(`${WORD} (\\d+)`))?.[1]));
}

async function markFirst(page: Page, count: number) {
	for (let i = 0; i < count; i++) {
		const saved = page.waitForResponse((r) => r.url().includes('rejectJob') && r.ok());
		await cards(page).nth(i).getByRole('button', { name: 'Not interested' }).click();
		await saved;
	}
}

describe('jobs marked Not interested', () => {
	const b = useBrowser();
	let profileId = 0;
	const clean = () => sql(`DELETE FROM jobs WHERE title LIKE '${WORD} %'`);

	beforeAll(async () => {
		await loginViaUI(b.page);
		const cookies = await b.context.cookies();
		profileId = Number(cookies.find((c) => c.name === 'selected_profile_id')?.value);
		if (!Number.isInteger(profileId)) {
			throw new Error('No selected_profile_id cookie after sign-in');
		}
		clean();
		sql(`
			WITH made AS (
				INSERT INTO jobs (status, title, company, job_description, date_posted, date_created)
				SELECT 'hiring', '${WORD} ' || n, 'Acme Corp',
					'A job made by jobs-not-interested.test.ts and deleted after it.',
					now() - n * interval '1 day', now()
				FROM generate_series(1, ${COUNT}) n
				RETURNING id
			)
			INSERT INTO job_importers (job_id, profile_id) SELECT id, ${profileId} FROM made
		`);
	});

	afterAll(() => {
		clean();
	});

	it('has no tab for them', async () => {
		await open(b.page, '/jobs');
		const tab = (name: string) =>
			b.page.locator('main').getByRole('link', { name, exact: true }).count();
		expect(await tab('Saved')).toBe(1);
		expect(await tab('Not interested')).toBe(0);
	});

	it('shows every job once when some are marked before scrolling on', async () => {
		const page = b.page;
		// Tall enough to mark at the top, short enough not to load page two yet.
		await open(page, `/jobs?q=${WORD}`);
		expect((await shown(page)).slice(0, 3)).toEqual([1, 2, 3]);
		expect(await cards(page).count()).toBe(20);
		await markFirst(page, 3);

		await cards(page).last().scrollIntoViewIfNeeded();
		await expect.poll(() => cards(page).count(), { timeout: 10000 }).toBe(COUNT);
		expect(await shown(page)).toEqual(Array.from({ length: COUNT }, (_, i) => i + 1));
	});

	it('leaves them out after that, counts them, and lists them on request', async () => {
		const page = b.page;
		await open(page, `/jobs?q=${WORD}`);
		expect((await shown(page))[0]).toBe(4);
		await page.getByText('3 jobs you marked Not interested are hidden.').waitFor();

		await page.getByRole('link', { name: 'Show them' }).click();
		await page.waitForURL(/status=rejected/);
		await expect.poll(() => shown(page)).toEqual([1, 2, 3]);

		// Taking the mark off is the same button, and puts the job back.
		const undone = page.waitForResponse((r) => r.url().includes('unrejectJob') && r.ok());
		await cards(page).first().getByRole('button', { name: 'Not interested' }).click();
		await undone;
		await page.getByRole('link', { name: 'Back to All' }).click();
		await page.waitForURL((u) => !u.searchParams.has('status'));
		await page.getByText('2 jobs you marked Not interested are hidden.').waitFor();
		expect((await shown(page))[0]).toBe(1);
	});

	it('counts a saved job on Overview before it has a score, as the Saved list does', async () => {
		const tile = async () => {
			await open(b.page, '/home');
			const text = await b.page.getByRole('link', { name: /Saved Jobs/ }).innerText();
			return Number(text.match(/\d+/)?.[0]);
		};
		const before = await tile();
		sql(`INSERT INTO job_statuses (profile_id, job_id, status)
			SELECT ${profileId}, id, 'saved' FROM jobs WHERE title = '${WORD} 9'`);
		expect(await tile()).toBe(before + 1);
	});
});
