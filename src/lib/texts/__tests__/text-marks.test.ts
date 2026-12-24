/** Which version is the text, and what the lists call it. */
import { describe, expect, it } from 'vitest';
import { liveVersion, markedEntries, textStatus } from '../text-marks';

const v = (id: number, marks: { final?: boolean; sent_on?: string } = {}) => ({ id, ...marks });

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
		expect(markedEntries(entries)).toEqual([{ id: 1, final: true, sent_on: undefined }]);
	});
});
