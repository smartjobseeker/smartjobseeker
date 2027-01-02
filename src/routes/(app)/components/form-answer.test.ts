import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionResult } from '$app/forms';

const calls = vi.hoisted(() => [] as unknown[]);
vi.mock('$app/forms', () => ({
	applyAction: async (result: unknown) => void calls.push(result)
}));
vi.mock('$app/navigation', () => ({ refreshAll: async () => void calls.push('refresh') }));

import { answerInPlace, applyInPlace, saveProblem } from './form-answer';

const location = '/applications/16/resume';
const refused = (data?: Record<string, unknown>): ActionResult => ({
	type: 'failure',
	status: 400,
	data,
	location
});

beforeEach(() => void (calls.length = 0));

describe('applyInPlace', () => {
	it('loads the data again and sets form, without what moves the focus', async () => {
		const data = { success: true, pdfError: null };
		expect(await applyInPlace({ type: 'success', status: 200, data, location })).toBe('');
		// SvelteKit takes the focus to the top of the page for a `success`.
		expect(calls).toEqual(['refresh', { type: 'failure', status: 200, data, location }]);
	});

	it('passes a refusal on and says why', async () => {
		const no = refused({ error: 'Not that one.' });
		expect(await applyInPlace(no)).toBe('Not that one.');
		expect(calls).toEqual([no]);
	});

	it('leaves the page as it is when the save never got there', async () => {
		const lost: ActionResult = {
			type: 'error',
			error: { status: 500, message: 'Failed to fetch' }
		};
		expect(await applyInPlace(lost)).toBe("That change couldn't be saved. Please try again.");
		expect(await applyInPlace(lost, 'No PDF.')).toBe('No PDF.');
		expect(calls).toEqual([]);
	});

	it('goes where a redirect says', async () => {
		const away: ActionResult = { type: 'redirect', status: 303, location: '/login' };
		await applyInPlace(away);
		expect(calls).toEqual([away]);
	});
});

describe('answerInPlace', () => {
	it('says in form.error that a save never got there, in place of the error page', async () => {
		await answerInPlace({ type: 'error', error: { status: 500, message: 'Failed to fetch' } });
		const error = "That change couldn't be saved. Please try again.";
		expect(calls).toEqual([{ type: 'failure', status: 500, data: { error }, location: '' }]);
	});
});

describe('saveProblem', () => {
	it('never takes a refusal without a reason for a save that worked', () => {
		for (const data of [undefined, {}, { error: '' }, { error: 3 }]) {
			expect(saveProblem(refused(data)), JSON.stringify(data)).toMatch(/couldn't be saved/);
		}
	});
});
