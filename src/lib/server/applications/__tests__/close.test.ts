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
		query: { applications: { findMany: async () => rows.value } },
		update: () => ({ set })
	}
}));
vi.mock('../status.ts', () => ({
	writeApplicationStatus: write,
	revertApplicationStatus: revert
}));

import { closeApplications, isClosingStatus, parseClosed, reopenApplications } from '../close.ts';

const UPDATED = '2026-08-01T10:00:00.000Z';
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
			{ id: 1, status: 'applying', step: 'Preparing', updated: UPDATED }
		]);
		expect(write).toHaveBeenCalledTimes(1);
		expect(write).toHaveBeenCalledWith(1, 7, {
			status: 'withdrawn',
			step: null,
			description: null
		});
	});

	it('offers only the endings that do not claim it was sent', () => {
		expect(['withdrawn', 'position_closed'].every(isClosingStatus)).toBe(true);
		expect(['rejected', 'accepted', 'applying', null].some(isClosingStatus)).toBe(false);
	});
});

describe('reopenApplications', () => {
	const closed = [{ id: 1, status: 'applying', step: 'Preparing', updated: UPDATED }];

	it('puts back the status, the stage and when it was last touched', async () => {
		rows.value = [{ id: 1, status: 'withdrawn' }];
		expect(await reopenApplications(closed, 7)).toBe(1);
		expect(revert).toHaveBeenCalledWith(1, 7, {
			status: 'applying',
			step: 'Preparing',
			description: null
		});
		expect(set).toHaveBeenCalledWith({ date_updated: new Date(UPDATED) });
	});

	it('leaves one alone that has moved on since, or is not theirs', async () => {
		rows.value = [{ id: 1, status: 'interviewing' }];
		expect(await reopenApplications([...closed, { ...closed[0], id: 99 }], 7)).toBe(0);
		expect(revert).not.toHaveBeenCalled();
	});
});

describe('parseClosed', () => {
	const entry = { id: 1, status: 'applying', step: null, updated: null };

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
		JSON.stringify([{ ...entry, updated: 'yesterday-ish' }])
	])('refuses %s', (value) => {
		expect(parseClosed(value)).toBeNull();
	});
});
