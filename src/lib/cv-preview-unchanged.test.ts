// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { documentFingerprint, unchangedNotice } from './cv-preview.ts';

function page(body: string): Document {
	return new DOMParser().parseFromString(
		`<!doctype html><html><body>${body}</body></html>`,
		'text/html'
	);
}

describe('documentFingerprint', () => {
	it('ignores the hydration data, which carries rows the page holds back', () => {
		const before = page('<h1>Alex Morgan</h1><script>const data = {"hidden":"old"}</script>');
		const after = page('<h1>Alex Morgan</h1><script>const data = {"hidden":"new"}</script>');
		expect(documentFingerprint(after)).toBe(documentFingerprint(before));
	});

	it('sees a change to the text', () => {
		const before = page('<p>Built the billing service</p>');
		const after = page('<p>Built and ran the billing service</p>');
		expect(documentFingerprint(after)).not.toBe(documentFingerprint(before));
	});

	it('sees a change to a link or a picture that leaves the text alone', () => {
		expect(documentFingerprint(page('<a href="https://a.example">Site</a>'))).not.toBe(
			documentFingerprint(page('<a href="https://b.example">Site</a>'))
		);
		expect(documentFingerprint(page('<img src="/one.png" alt="">'))).not.toBe(
			documentFingerprint(page('<img src="/two.png" alt="">'))
		);
	});

	it('does not count a change in white space', () => {
		expect(documentFingerprint(page('<p>Acme  Corp\n</p>'))).toBe(
			documentFingerprint(page('<p>Acme Corp</p>'))
		);
	});
});

describe('unchangedNotice', () => {
	it('names the version and language, and why a version can leave an entry out', () => {
		const notice = unchangedNotice({
			doc: 'resume',
			version: 'Backend',
			template: null,
			language: 'German'
		});
		expect(notice.title).toBe(
			"The last change to your profile doesn't show on this resume (version “Backend”, in German)."
		);
		expect(notice.reasons.join(' ')).toContain('kept off “Backend”');
		expect(notice.reasons.join(' ')).toContain('another language');
	});

	it('gives the complete profile no version reasons, since it prints every row', () => {
		const notice = unchangedNotice({
			doc: 'complete',
			version: null,
			template: null,
			language: null
		});
		expect(notice.title).toBe(
			"The last change to your profile doesn't show on this complete profile."
		);
		expect(notice.reasons).toEqual(['What changed is a setting no document prints.']);
	});
});
