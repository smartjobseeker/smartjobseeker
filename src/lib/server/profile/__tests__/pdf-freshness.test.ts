import { describe, expect, it } from 'vitest';
import {
	filesOutOfDate,
	lastPrintedChange,
	pdfsOutOfDate,
	type VersionStamp
} from '../pdf-freshness';

const d = (iso: string) => new Date(iso);
const versions = (...vs: VersionStamp[]) => new Map(vs.map((v) => [v.id, v]));

describe('lastPrintedChange', () => {
	it('takes the latest of the profile, the version and what it builds on', () => {
		const vs = versions(
			{ id: 1, date_updated: d('2026-01-02'), extendsIds: [2] },
			{ id: 2, date_updated: d('2026-01-05'), extendsIds: [] }
		);
		expect(lastPrintedChange(1, vs, d('2026-01-03'))).toEqual(d('2026-01-05'));
		expect(lastPrintedChange(2, vs, d('2026-01-09'))).toEqual(d('2026-01-09'));
	});

	it('does not count a version that builds on this one', () => {
		const vs = versions(
			{ id: 1, date_updated: d('2026-01-01'), extendsIds: [] },
			{ id: 2, date_updated: d('2026-01-05'), extendsIds: [1] }
		);
		expect(lastPrintedChange(1, vs, null)).toEqual(d('2026-01-01'));
	});

	it('survives an extension cycle', () => {
		const vs = versions(
			{ id: 1, date_updated: d('2026-01-01'), extendsIds: [2] },
			{ id: 2, date_updated: d('2026-01-02'), extendsIds: [1] }
		);
		expect(lastPrintedChange(1, vs, null)).toEqual(d('2026-01-02'));
	});

	it('is null when nothing is known', () => {
		const vs = versions({ id: 1, date_updated: null, extendsIds: [] });
		expect(lastPrintedChange(1, vs, null)).toBeNull();
	});
});

describe('pdfsOutOfDate', () => {
	const change = d('2026-01-05');

	it('is out of date when either document predates the change', () => {
		expect(pdfsOutOfDate({ resume: d('2026-01-06'), cv: d('2026-01-04') }, change)).toBe(true);
	});

	it('is current when both were made after it', () => {
		expect(pdfsOutOfDate({ resume: d('2026-01-06'), cv: d('2026-01-06') }, change)).toBe(false);
	});

	it('never says out of date without both PDFs or a known change', () => {
		expect(pdfsOutOfDate({ resume: d('2026-01-01'), cv: null }, change)).toBe(false);
		expect(pdfsOutOfDate({ resume: d('2026-01-01'), cv: d('2026-01-01') }, null)).toBe(false);
	});
});

describe('filesOutOfDate', () => {
	const change = d('2026-01-05');

	it('is out of date when any file predates the change', () => {
		expect(filesOutOfDate([d('2026-01-06'), d('2026-01-04')], change)).toBe(true);
	});

	it('is current when every file was made after it', () => {
		expect(filesOutOfDate([d('2026-01-06'), d('2026-01-07')], change)).toBe(false);
	});

	it('never says out of date with a file missing, no files, or no known change', () => {
		expect(filesOutOfDate([d('2026-01-01'), null], change)).toBe(false);
		expect(filesOutOfDate([], change)).toBe(false);
		expect(filesOutOfDate([d('2026-01-01')], null)).toBe(false);
	});
});
