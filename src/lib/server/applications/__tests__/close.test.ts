/**
 * Tests for closing several applications at once: whose and which ones it
 * touches, and that an undo puts back what was there without making a forgotten
 * application look freshly worked on.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rows, write, revert, set } = vi.hoisted(() => ({
	rows: { value: [] as Record<string, unknown>[] },
	write: vi.fn(async () => ({ from: 'applying' }) as unknown),
	revert: vi.fn(async () => true),
	set: vi.fn(() => ({ where: async () => undefined }))
}));

vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		query: {
			applications: { findMany: async () => rows.value, findFirst: async () => rows.value[0] }
		},
		update: () => ({ set })
	}
}));
vi.mock('../activity.ts', () => ({
	attachLastActivity: async (apps: Record<string, unknown>[]) =>
		apps.map((app) => ({ ...app, last_worked_on: app.date_updated }))
}));
vi.mock('../status.ts', () => ({
	writeApplicationStatus: write,
	revertApplicationStatus: revert
}));

import {
	closeApplications,
	discontinueApplication,
	isClosingStatus,
	parseClosed,
	reopenApplications
} from '../close.ts';

const UPDATED = '2026-08-01T10:00:00.000Z';
const CLOSED_AT = '2026-10-01T10:00:00.000Z';
const draft = (id: number, status = 'applying') => ({
	id,
	status,
	status_step: 'Preparing',
	date_updated: new Date(UPDATED)
});

beforeEach(() => {
	vi.clearAllMocks();
	rows.value = [];
});

describe('closeApplications', () => {
	it('closes the open ones and answers with what they were', async () => {
		rows.value = [draft(1), draft(2, 'accepted')];
		expect(await closeApplications([1, 2], 7, 'withdrawn')).toEqual([
			{
				id: 1,
				status: 'applying',
				step: 'Preparing',
				updated: UPDATED,
				closedAt: expect.any(String)
			}
		]);
		expect(write).toHaveBeenCalledTimes(1);
		expect(write).toHaveBeenCalledWith(1, 7, {
			status: 'withdrawn',
			step: null,
			description: null
		});
	});

	it('leaves one alone that was picked up again since the page was opened', async () => {
		rows.value = [draft(1), { ...draft(2), date_updated: new Date() }];
		expect((await closeApplications([1, 2], 7, 'withdrawn')).map((app) => app.id)).toEqual([1]);
		expect(write).toHaveBeenCalledTimes(1);
	});

	it('answers with the ones it closed when a later one fails, so they can be undone', async () => {
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		rows.value = [draft(1), draft(2), draft(3)];
		write.mockResolvedValueOnce({ from: 'applying' }).mockRejectedValueOnce(new Error('gone'));
		expect((await closeApplications([1, 2, 3], 7, 'withdrawn')).map((app) => app.id)).toEqual([1]);
		expect(logged).toHaveBeenCalled();
		logged.mockRestore();
	});

	it('fails when it could close none of them', async () => {
		rows.value = [draft(1)];
		write.mockRejectedValueOnce(new Error('gone'));
		await expect(closeApplications([1], 7, 'withdrawn')).rejects.toThrow('gone');
	});

	it('offers only the endings that do not claim it was sent', () => {
		expect(['withdrawn', 'position_closed'].every(isClosingStatus)).toBe(true);
		expect(['rejected', 'accepted', 'applying', null].some(isClosingStatus)).toBe(false);
	});
});

describe('discontinueApplication', () => {
	it('closes one that has not gone quiet, and answers with what it was', async () => {
		const updated = new Date();
		rows.value = [{ ...draft(1, 'interviewing'), date_updated: updated }];
		expect(await discontinueApplication(1, 7)).toEqual({
			id: 1,
			status: 'interviewing',
			step: 'Preparing',
			updated: updated.toISOString(),
			closedAt: expect.any(String)
		});
		expect(write).toHaveBeenCalledWith(1, 7, {
			status: 'withdrawn',
			step: null,
			description: null
		});
	});

	it('does not overwrite an ending, or touch one that is not there', async () => {
		rows.value = [draft(1, 'accepted')];
		expect(await discontinueApplication(1, 7)).toBeNull();
		rows.value = [];
		expect(await discontinueApplication(1, 7)).toBeNull();
		expect(write).not.toHaveBeenCalled();
	});
});

describe('reopenApplications', () => {
	const closed = [
		{ id: 1, status: 'applying', step: 'Preparing', updated: UPDATED, closedAt: CLOSED_AT }
	];

	it('puts back the status, the stage and when it was last touched', async () => {
		rows.value = [{ id: 1, status: 'withdrawn', date_updated: new Date(CLOSED_AT) }];
		expect(await reopenApplications(closed, 7)).toBe(1);
		expect(revert).toHaveBeenCalledWith(1, 7, {
			status: 'applying',
			step: 'Preparing',
			description: null
		});
		expect(set).toHaveBeenCalledWith({ date_updated: new Date(UPDATED) });
	});

	it('counts what was changed on it while it was closed as working on it', async () => {
		rows.value = [
			{ id: 1, status: 'withdrawn', date_updated: new Date(Date.parse(CLOSED_AT) + 60_000) }
		];
		expect(await reopenApplications(closed, 7)).toBe(1);
		expect(revert).toHaveBeenCalledTimes(1);
		expect(set).not.toHaveBeenCalled();
	});

	it('leaves one alone that has moved on since, or is not theirs', async () => {
		rows.value = [{ id: 1, status: 'interviewing' }];
		expect(await reopenApplications([...closed, { ...closed[0], id: 99 }], 7)).toBe(0);
		expect(revert).not.toHaveBeenCalled();
	});
});

describe('parseClosed', () => {
	const entry = { id: 1, status: 'applying', step: null, updated: null, closedAt: CLOSED_AT };

	it('reads back what closing answered', () => {
		expect(parseClosed(JSON.stringify([entry]))).toEqual([entry]);
	});

	it.each([
		null,
		'not json',
		'{}',
		JSON.stringify([{ ...entry, id: '1' }]),
		JSON.stringify([{ ...entry, status: 'made-up' }]),
		JSON.stringify([{ ...entry, status: '__proto__' }]),
		JSON.stringify([{ ...entry, status: 'accepted' }]),
		JSON.stringify([{ ...entry, updated: 'yesterday-ish' }]),
		JSON.stringify([{ ...entry, closedAt: undefined }])
	])('refuses %s', (value) => {
		expect(parseClosed(value)).toBeNull();
	});
});
