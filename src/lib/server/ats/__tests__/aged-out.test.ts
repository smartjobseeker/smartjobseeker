import { describe, expect, it } from 'vitest';
import { dropAgedOut } from '../aged-out.js';

const now = new Date('2026-12-06T00:00:00Z');
const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000);
const posting = (externalId: string, publishedAt: Date | null) => ({ externalId, publishedAt });

describe('dropAgedOut', () => {
	it('keeps a posting inside the limit and one with no date', () => {
		const list = [
			posting('new', daysAgo(3)),
			posting('edge', daysAgo(120)),
			posting('undated', null)
		];
		expect(dropAgedOut(list, new Set(), 120, now)).toEqual(list);
	});

	it('does not bring back a posting past the limit', () => {
		const list = [posting('old', daysAgo(121)), posting('new', daysAgo(3))];
		expect(dropAgedOut(list, new Set(), 120, now).map((p) => p.externalId)).toEqual(['new']);
	});

	it('still writes an old posting whose row we hold, so a promoted one is not closed', () => {
		const list = [posting('promoted', daysAgo(400)), posting('gone', daysAgo(400))];
		expect(dropAgedOut(list, new Set(['promoted']), 120, now).map((p) => p.externalId)).toEqual([
			'promoted'
		]);
	});
});
