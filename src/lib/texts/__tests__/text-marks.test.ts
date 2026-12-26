/** Which version is the text, and what the lists call it. */
import { describe, expect, it } from 'vitest';
import {
	liveVersion,
	markedEntries,
	textStatus,
	waitingVersions,
	workingVersion
} from '../text-marks';

const v = (
	id: number,
	marks: { final?: boolean; sent_on?: string; waiting?: boolean; undecided?: boolean } = {}
) => ({
	id,
	waiting: false,
	...marks
});
const waits = { waiting: true };

describe('liveVersion', () => {
	it('is the newest while nothing is marked, whatever order they come in', () => {
		expect(liveVersion([v(3), v(1), v(2)])?.id).toBe(3);
		expect(liveVersion([])).toBeNull();
	});

	it('is the final one, also when a newer draft or a sent one is there', () => {
		expect(liveVersion([v(1), v(2, { final: true }), v(3)])?.id).toBe(2);
		expect(liveVersion([v(1, { final: true }), v(2, { sent_on: '2026-12-24' })])?.id).toBe(1);
	});

	it('is the last one sent when none is final, so a later draft does not replace it', () => {
		expect(
			liveVersion([v(1, { sent_on: '2026-12-20' }), v(2, { sent_on: '2026-12-24' }), v(3)])?.id
		).toBe(2);
		expect(
			liveVersion([v(1, { sent_on: '2026-12-24' }), v(2, { sent_on: '2026-12-24' })])?.id
		).toBe(2);
	});
});

describe('a version an AI wrote', () => {
	const ids = (versions: { id: number }[]) => versions.map((version) => version.id);

	it('waits beside the text, and so does the next one', () => {
		const trail = [v(1), v(2, waits), v(3, waits)];
		expect(liveVersion(trail)?.id).toBe(1);
		expect(ids(waitingVersions(trail))).toEqual([2, 3]);
	});

	it('never becomes the text because a mark goes or a later version is deleted', () => {
		expect(liveVersion([v(1, { final: true }), v(2, waits)])?.id).toBe(1);
		expect(liveVersion([v(1, { sent_on: '2026-12-24' }), v(2, waits)])?.id).toBe(1);
		expect(liveVersion([v(1), v(2, waits), v(3)])?.id).toBe(3);
		// Each with the mark, or version 3, gone.
		expect(liveVersion([v(1), v(2, waits)])?.id).toBe(1);
	});

	it('is the text while it is marked final or sent, and waits again after', () => {
		expect(liveVersion([v(1), v(2, { ...waits, final: true })])?.id).toBe(2);
		expect(liveVersion([v(1), v(2, { ...waits, sent_on: '2026-12-24' })])?.id).toBe(2);
		expect(waitingVersions([v(1), v(2, { ...waits, final: true })])).toEqual([]);
	});

	it('is offered beside a final text, unless it was there when they marked that one', () => {
		const newer = { ...waits, undecided: true };
		expect(ids(waitingVersions([v(1, { final: true }), v(2, newer)]))).toEqual([2]);
		expect(waitingVersions([v(1, { final: true }), v(2, waits)])).toEqual([]);
	});

	it('is not offered once the user wrote on, or a version was sent', () => {
		const newer = { ...waits, undecided: true };
		expect(waitingVersions([v(1), v(2, newer), v(3)])).toEqual([]);
		expect(waitingVersions([v(1, { sent_on: '2026-12-24' }), v(2, newer)])).toEqual([]);
		// Also behind a later final one: using it would put the sent text back.
		expect(
			waitingVersions([v(1, { sent_on: '2026-12-24' }), v(2, { final: true }), v(3, newer)])
		).toEqual([]);
	});
});

describe('workingVersion', () => {
	const t = (
		id: number,
		source: string,
		marks: Parameters<typeof v>[1] = {},
		undecided = false
	) => ({
		...v(id, marks),
		source,
		undecided
	});
	const typed = t(1, 'manual_edit');

	it('is what the app’s own AI wrote last, also while that waits', () => {
		const trail = [typed, t(2, 'ai_revision', waits, true), t(3, 'ai_revision', waits, true)];
		expect(workingVersion(trail)?.id).toBe(3);
		expect(liveVersion(trail)?.id).toBe(1);
	});

	it('is never what a connected app suggested', () => {
		expect(workingVersion([typed, t(2, 'agent_revision', waits, true)])?.id).toBe(1);
		const between = [typed, t(2, 'ai_revision', waits, true), t(3, 'agent_revision', waits, true)];
		expect(workingVersion(between)?.id).toBe(2);
		// Unless they used it.
		expect(workingVersion([typed, t(2, 'agent_revision')])?.id).toBe(2);
	});

	it('is the one they chose instead of a later one, or wrote after it', () => {
		// Choosing version 1 settled version 2 (`markVersion`), which stays on offer.
		const passedOver = [typed, t(2, 'ai_revision', waits)];
		expect(workingVersion(passedOver)?.id).toBe(1);
		expect(waitingVersions(passedOver)).toHaveLength(1);
		expect(workingVersion([typed, t(2, 'ai_revision', waits, true), t(3, 'manual_edit')])?.id).toBe(
			3
		);
	});
});

describe('textStatus', () => {
	it('says where the text stands', () => {
		expect(textStatus('  ', [])).toBe('empty');
		expect(textStatus('Hi', [])).toBe('draft');
		expect(textStatus('Hi', [v(1), v(2)])).toBe('draft');
		expect(textStatus('Hi', [v(1, { final: true }), v(2)])).toBe('final');
		expect(textStatus('Hi', [v(1, { final: true, sent_on: '2026-12-24' })])).toBe('sent');
	});

	it('is about the version that is the text, not about one sent before it', () => {
		expect(textStatus('Hi', [v(1, { sent_on: '2026-12-24' }), v(2, { final: true })])).toBe(
			'final'
		);
	});

	it('reads the timeline, leaving out the turns without a text', () => {
		const entries = [
			{ versionId: 1, type: 'ai_revision', content: 'Hi', final: true, undecided: true },
			{ versionId: 2, type: 'ai_advice', content: null }
		];
		expect(markedEntries(entries)).toEqual([
			{
				id: 1,
				source: 'ai_revision',
				final: true,
				sent_on: undefined,
				waiting: undefined,
				undecided: true
			}
		]);
	});
});
