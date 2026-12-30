/** Which logged edits the daily clean-up may delete, and that it can be turned off. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkerRuntime } from '#lib/server/worker/runtime.ts';
import { prunableEdits, type PrunableRow } from '../field-history.ts';

const CUTOFF = new Date('2026-06-01T00:00:00Z');
let nextId = 1;

/** A change by the applicant, long before the cutoff and a day after the one before it. */
function row(capability: string, previous: Record<string, unknown>, more = {}): PrunableRow {
	const id = nextId++;
	return {
		id,
		source: 'ui',
		capability,
		target: { id: 7 },
		fields: {},
		previous,
		reverted_at: null,
		date_created: new Date(Date.UTC(2026, 0, id)),
		date_updated: null,
		...more
	} as PrunableRow;
}

const edits = (count: number, more = {}) =>
	Array.from({ length: count }, (_, i) => row('edit_side_project', { summary: `Text ${i}` }, more));

describe('prunableEdits', () => {
	it('takes the old edits of a text, but not the last ten', () => {
		const rows = edits(12);
		expect(prunableEdits(rows, CUTOFF)).toEqual([rows[0].id, rows[1].id]);
	});

	it('leaves every other change: added, deleted, reordered, and an edit without a text', () => {
		const rows = [
			row('add_side_project', {}),
			row('reorder_side_project', { sort: 1 }),
			row('edit_side_project', { start_date: '2020-01-01' }),
			row('delete_side_project', { name: 'Harbour map', summary: 'A map of the harbour' })
		];
		expect(prunableEdits(rows, CUTOFF)).toEqual([]);
	});

	it('keeps the deletion of an item, and none of the edits before it', () => {
		const before = edits(3);
		const deletion = row('delete_side_project', { summary: 'Text 3' });
		expect(prunableEdits([...before, deletion], CUTOFF)).toEqual(before.map((r) => r.id));
	});

	it("leaves the assistant's edits, and recent ones", () => {
		const agent = edits(12, { source: 'chat' });
		const recent = edits(12, { date_created: new Date('2026-06-02T00:00:00Z') });
		expect(prunableEdits(agent, CUTOFF)).toEqual([]);
		expect(prunableEdits(recent, CUTOFF)).toEqual([]);
	});
});

describe('SJS_FIELD_HISTORY_RETENTION_DAYS', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.resetModules();
	});

	it.each([
		['0', 0],
		['', 1]
	])('set to "%s" starts the clean-up %i time(s)', async (value, times) => {
		vi.stubEnv('SJS_FIELD_HISTORY_RETENTION_DAYS', value);
		vi.spyOn(console, 'log').mockImplementation(() => {});
		vi.resetModules();
		const { startFieldHistoryPrune } = await import('#lib/server/worker/housekeeping.ts');
		const start = vi.fn();
		await startFieldHistoryPrune({ periodicJobs: { start } } as unknown as WorkerRuntime);
		expect(start).toHaveBeenCalledTimes(times);
	});
});
