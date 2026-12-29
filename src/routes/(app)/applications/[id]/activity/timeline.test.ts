import { describe, expect, it } from 'vitest';
import type { RecordEntry, StatusEntry } from './activity-stream';
import { buildTimeline, hiddenStepCount } from './timeline';

/** An entry of a day, written down at `logged`, that same day at ten by default. */
const entry = (
	id: number,
	day: string,
	logged = `${day}T10:00:00Z`,
	type = 'note'
): RecordEntry => ({
	kind: 'record',
	id: `r${id}`,
	at: new Date(day),
	loggedAt: new Date(logged),
	record_type: type,
	title: `Entry ${id}`,
	content: '',
	gist: null,
	step: null,
	contacts: [],
	fileId: null,
	file: null,
	extractionStatus: 'none'
});

const status = (id: number, to_status: string, at: string): StatusEntry => ({
	kind: 'status',
	id: `s${id}`,
	at: new Date(at),
	to_status,
	step: null,
	action: null,
	action_date: null,
	description: null
});

/** The timeline as text: each phase, then its days with what is on them. */
const outline = (...args: Parameters<typeof buildTimeline>) =>
	buildTimeline(...args).map((p) => [
		p.label,
		...p.days.map((d) => `${d.key}: ${d.items.map((i) => i.id).join(' ')}`)
	]);

const applying = status(1, 'applying', '2026-09-01T09:00:00Z');
const interviewing = status(2, 'interviewing', '2026-09-10T12:00:00Z');

describe('buildTimeline', () => {
	it('puts entries by day under the phase they fell in, newest first', () => {
		const records = [entry(1, '2026-09-02'), entry(2, '2026-09-12'), entry(3, '2026-09-12')];
		expect(outline(records, [applying, interviewing])).toEqual([
			['Interviewing', '2026-09-12: r3 r2'],
			['Applying', '2026-09-02: r1']
		]);
	});

	it('has no headings when no status was logged', () => {
		expect(outline([entry(1, '2026-09-02')], [])).toEqual([[null, '2026-09-02: r1']]);
	});

	it('keeps a phase nothing was written down in', () => {
		expect(outline([], [applying, interviewing])).toEqual([['Interviewing'], ['Applying']]);
	});

	it('puts what came before the first change in Applying, logged or not', () => {
		const early = entry(1, '2026-08-20');
		expect(outline([early], [applying])).toEqual([['Applying', '2026-08-20: r1']]);
		const [, first] = buildTimeline([early], [interviewing]);
		expect(first).toMatchObject({ label: 'Applying', change: null });
		expect(first.days).toHaveLength(1);
	});

	it('orders a day by when things were written down', () => {
		const records = [
			entry(1, '2026-09-10', '2026-09-10T11:00:00Z'),
			entry(2, '2026-09-10', '2026-09-10T13:00:00Z'),
			// Written down a week later: only its day is known, so it goes first.
			entry(3, '2026-09-10', '2026-09-17T13:00:00Z')
		];
		expect(outline(records, [applying, interviewing])).toEqual([
			['Interviewing', '2026-09-10: r2'],
			['Applying', '2026-09-10: r1 r3']
		]);
	});

	describe('an ending filed as another ending', () => {
		const rejected = status(3, 'rejected', '2026-09-20T09:00:00Z');
		const closed = status(4, 'position_closed', '2026-09-25T09:00:00Z');

		it('is one ending, the way it says now', () => {
			expect(outline([], [applying, rejected, closed])).toEqual([
				['Position closed'],
				['Applying']
			]);
			expect(outline([], [applying, rejected, closed], { showSteps: true })).toEqual([
				['Position closed'],
				['Applying', '2026-09-20: s3']
			]);
		});

		it('is two when something happened in between', () => {
			expect(outline([entry(1, '2026-09-22')], [applying, rejected, closed])).toEqual([
				['Position closed'],
				['Not selected', '2026-09-22: r1'],
				['Applying']
			]);
		});
	});

	it('shows the steps within a phase only when asked', () => {
		const step = status(3, 'interviewing', '2026-09-12T12:00:00Z');
		const records = [entry(1, '2026-09-12')];
		const statuses = [applying, interviewing, step];
		expect(hiddenStepCount(records, statuses)).toBe(1);
		expect(outline(records, statuses)[0]).toEqual(['Interviewing', '2026-09-12: r1']);
		expect(outline(records, statuses, { showSteps: true })[0]).toEqual([
			'Interviewing',
			'2026-09-12: s3 r1'
		]);
	});

	it('filtered by type, leaves out the phases without one', () => {
		const records = [
			entry(1, '2026-09-02', undefined, 'message'),
			entry(2, '2026-09-12', undefined, 'transcript')
		];
		expect(outline(records, [applying, interviewing], { type: 'message' })).toEqual([
			['Applying', '2026-09-02: r1']
		]);
	});
});
