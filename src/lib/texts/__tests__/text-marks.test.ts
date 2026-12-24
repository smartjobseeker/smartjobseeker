/** Which version is the text, and what the lists call it. */
import { describe, expect, it } from 'vitest';
import {
	liveVersion,
	markedEntries,
	newestVersion,
	textStatus,
	waitingVersions
} from '../text-marks';

const v = (id: number, marks: { final?: boolean; sent_on?: string; waiting?: boolean } = {}) => ({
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

describe('a version a connected app wrote', () => {
	const ids = (versions: { id: number }[]) => versions.map((version) => version.id);

	it('waits beside the text, and so does the next one', () => {
		const trail = [v(1), v(2, waits), v(3, waits)];
		expect(liveVersion(trail)?.id).toBe(1);
		expect(newestVersion(trail)?.id).toBe(1);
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

	it('is not offered once the user wrote on, or beside a final or sent text', () => {
		expect(waitingVersions([v(1), v(2, waits), v(3)])).toEqual([]);
		expect(waitingVersions([v(1, { final: true }), v(2, waits)])).toEqual([]);
		expect(waitingVersions([v(1, { sent_on: '2026-12-24' }), v(2, waits)])).toEqual([]);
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
			{ versionId: 1, content: 'Hi', final: true },
			{ versionId: 2, content: null }
		];
		expect(markedEntries(entries)).toEqual([
			{ id: 1, final: true, sent_on: undefined, waiting: undefined }
		]);
	});
});
