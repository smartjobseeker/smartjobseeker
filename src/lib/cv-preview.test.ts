import { describe, expect, it } from 'vitest';
import {
	askedChoice,
	parseRemembered,
	pickPreview,
	previewDocumentUrl,
	type PreviewOptions
} from './cv-preview';

const options: PreviewOptions = {
	versions: ['backend', 'frontend', 'short'],
	publicResumeVersion: 'frontend',
	publicCvVersion: 'backend',
	templates: ['acme'],
	locales: ['en', 'de']
};

describe('pickPreview', () => {
	it('opens on the public resume version by default', () => {
		expect(pickPreview({}, {}, options)).toEqual({
			doc: 'resume',
			version: 'frontend',
			template: 'default',
			lang: 'en'
		});
	});

	it('takes the public CV version for a CV', () => {
		expect(pickPreview({ doc: 'cv' }, {}, options).version).toBe('backend');
	});

	it('falls back to the public CV, then the newest version', () => {
		const noResume = { ...options, publicResumeVersion: null };
		expect(pickPreview({}, {}, noResume)).toMatchObject({ doc: 'cv', version: 'backend' });

		const none = { ...noResume, publicCvVersion: null };
		expect(pickPreview({}, {}, none)).toMatchObject({ doc: 'resume', version: 'backend' });
	});

	it('prefers the URL over the cookie, and the cookie over the default', () => {
		const remembered = { doc: 'cv' as const, version: 'short', template: 'acme', lang: 'de' };
		expect(pickPreview({}, remembered, options)).toEqual(remembered);
		expect(pickPreview({ version: 'frontend', lang: 'en' }, remembered, options)).toEqual({
			doc: 'cv',
			version: 'frontend',
			template: 'acme',
			lang: 'en'
		});
	});

	it('drops what the profile no longer has', () => {
		const stale = { version: 'deleted', template: 'gone', lang: 'fr' };
		expect(pickPreview({}, stale, options)).toEqual({
			doc: 'resume',
			version: 'frontend',
			template: 'default',
			lang: 'en'
		});
	});

	it('names no version for the complete profile, or a profile without any', () => {
		expect(pickPreview({ doc: 'complete' }, {}, options).version).toBeNull();
		const empty = { ...options, versions: [], publicResumeVersion: null, publicCvVersion: null };
		expect(pickPreview({}, {}, empty).version).toBeNull();
	});
});

describe('parseRemembered', () => {
	it('reads its own cookie and ignores anything else', () => {
		expect(parseRemembered(JSON.stringify({ doc: 'cv', version: 'x', lang: 5 }))).toEqual({
			doc: 'cv',
			version: 'x',
			template: undefined,
			lang: undefined
		});
		expect(parseRemembered('not json')).toEqual({});
		expect(parseRemembered(undefined)).toEqual({});
	});
});

describe('askedChoice', () => {
	it('ignores a document it does not know', () => {
		expect(askedChoice(new URLSearchParams('doc=letter&version=a')).doc).toBeUndefined();
	});
});

describe('previewDocumentUrl', () => {
	it('names the version even when it is the public one', () => {
		expect(
			previewDocumentUrl('alex', {
				doc: 'resume',
				version: 'frontend',
				template: 'acme',
				lang: 'de'
			})
		).toBe('/p/alex/resume?version=frontend&template=acme&lang=de');
	});

	it('opens the complete profile with only its language', () => {
		expect(
			previewDocumentUrl('alex', { doc: 'complete', version: null, template: 'acme', lang: 'en' })
		).toBe('/p/alex/complete');
		expect(
			previewDocumentUrl('alex', {
				doc: 'complete',
				version: null,
				template: 'default',
				lang: 'de'
			})
		).toBe('/p/alex/complete?lang=de');
	});
});
