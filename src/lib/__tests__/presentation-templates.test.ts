/**
 * What a renderer takes from a template config.
 *
 * A config is JSON, and a profile import stores the one its archive carries.
 * The editor's form checks a font and a colour before saving them; an archive
 * is not the editor. So the values are checked again where they are used, and
 * these are the checks: every renderer writes the result into a `style`
 * attribute, a stylesheet or a URL, on a public page and in the headless
 * browser that prints documents.
 */
import { describe, expect, it } from 'vitest';
import {
	assetUrl,
	isHexColour,
	TEMPLATE_FONTS,
	templateColour,
	templateFont
} from '../presentation-templates';

describe('templateFont', () => {
	it('keeps every bundled family', () => {
		for (const font of TEMPLATE_FONTS) expect(templateFont(font, 'Carlito')).toBe(font);
	});

	it('falls back for anything else', () => {
		expect(templateFont(undefined, 'Poppins')).toBe('Poppins');
		expect(templateFont('Comic Sans MS', 'Poppins')).toBe('Poppins');
		expect(templateFont('poppins', 'Carlito')).toBe('Carlito');
		expect(templateFont(42, 'Carlito')).toBe('Carlito');
	});

	it('falls back for a value that would close the declaration', () => {
		const hostile = [
			"x'; background: url(https://example.com/a) ; --y: '",
			'Poppins;background:url(//example.com)',
			"x'}</style><script>fetch('/api')</script>"
		];
		for (const value of hostile) expect(templateFont(value, 'Noto Sans')).toBe('Noto Sans');
	});
});

describe('templateColour', () => {
	it('keeps a hex colour, short or long, in either case', () => {
		for (const colour of ['#fff', '#FFD400', '#2563eb', '#11223344']) {
			expect(isHexColour(colour)).toBe(true);
			expect(templateColour(colour, '#000000')).toBe(colour);
		}
	});

	it('falls back for anything that is not one', () => {
		for (const value of [
			undefined,
			null,
			'',
			'red',
			'rgb(0,0,0)',
			'#12',
			'#ggg',
			'#fff; background: url(https://example.com/a)',
			'url(https://example.com/a)'
		]) {
			expect(templateColour(value, '#2563eb')).toBe('#2563eb');
			expect(templateColour(value, null)).toBeNull();
		}
	});
});

describe('assetUrl', () => {
	const ID = '3f4a9c02-1b7e-4d51-9c8a-2e6f70b1d4aa';

	it('addresses a file id', () => {
		expect(assetUrl(ID)).toBe(`/assets/${ID}`);
		expect(assetUrl(ID.toUpperCase())).toBe(`/assets/${ID.toUpperCase()}`);
	});

	it('is nothing for an empty slot', () => {
		expect(assetUrl(null)).toBeNull();
		expect(assetUrl(undefined)).toBeNull();
		expect(assetUrl('')).toBeNull();
	});

	// The result goes into `src`, `href` and `url('…')`.
	it('is nothing for a value that is not a file id', () => {
		for (const value of [
			'../api/profile/1',
			`${ID}/../../api/x`,
			`${ID}') ; background: url('https://example.com/a`,
			'https://example.com/a.png',
			'poppins'
		]) {
			expect(assetUrl(value)).toBeNull();
		}
	});
});
