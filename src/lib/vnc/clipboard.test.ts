import { describe, expect, it } from 'vitest';
import { clipboardShortcut, fromCutText, isMacPlatform, toCutText } from './clipboard.ts';

describe('toCutText', () => {
	it('passes ASCII through unchanged', () => {
		expect(toCutText('plain text 123')).toBe('plain text 123');
	});

	it('gives one character per UTF-8 byte', () => {
		// "é" is C3 A9 in UTF-8; noVNC would otherwise send the single Latin-1 byte E9.
		expect(toCutText('é')).toBe('\u00c3\u00a9');
		// "€" is three bytes; noVNC would otherwise send "?".
		expect(toCutText('€')).toBe('\u00e2\u0082\u00ac');
		for (const ch of toCutText('日本 “quotes” – 🙂')) {
			expect(ch.charCodeAt(0)).toBeLessThanOrEqual(0xff);
		}
	});

	it('turns Windows and old Mac line ends into \\n', () => {
		expect(toCutText('a\r\nb\rc\nd')).toBe('a\nb\nc\nd');
	});
});

describe('fromCutText', () => {
	it('reads back what toCutText wrote', () => {
		const text = 'naïve – € “quotes” 日本 🙂\nsecond line';
		expect(fromCutText(toCutText(text))).toBe(text);
	});

	it('leaves text that is not UTF-8 as noVNC decoded it', () => {
		// A lone Latin-1 "é" (E9) is not valid UTF-8.
		expect(fromCutText('caf\u00e9')).toBe('caf\u00e9');
	});

	it('leaves text with characters beyond one byte alone', () => {
		expect(fromCutText('already “decoded”')).toBe('already “decoded”');
	});
});

describe('clipboardShortcut', () => {
	const key = (k: Partial<KeyboardEvent>) => ({
		key: '',
		code: '',
		ctrlKey: false,
		metaKey: false,
		altKey: false,
		...k
	});

	it('finds Ctrl+V, Ctrl+C and Ctrl+X off a Mac', () => {
		expect(clipboardShortcut(key({ key: 'v', code: 'KeyV', ctrlKey: true }), false)).toBe('paste');
		expect(clipboardShortcut(key({ key: 'c', code: 'KeyC', ctrlKey: true }), false)).toBe('copy');
		expect(clipboardShortcut(key({ key: 'x', code: 'KeyX', ctrlKey: true }), false)).toBe('copy');
	});

	it('takes Ctrl+Shift+V as a paste', () => {
		expect(clipboardShortcut(key({ key: 'V', code: 'KeyV', ctrlKey: true }), false)).toBe('paste');
	});

	it('takes Cmd as well as Ctrl on a Mac, and only Ctrl elsewhere', () => {
		expect(clipboardShortcut(key({ key: 'v', code: 'KeyV', metaKey: true }), true)).toBe('paste');
		expect(clipboardShortcut(key({ key: 'v', code: 'KeyV', ctrlKey: true }), true)).toBe('paste');
		expect(clipboardShortcut(key({ key: 'v', code: 'KeyV', metaKey: true }), false)).toBe(null);
	});

	it('ignores a press with Alt, without a modifier, or of another letter', () => {
		expect(
			clipboardShortcut(key({ key: 'v', code: 'KeyV', ctrlKey: true, altKey: true }), false)
		).toBe(null);
		expect(clipboardShortcut(key({ key: 'v', code: 'KeyV' }), false)).toBe(null);
		expect(clipboardShortcut(key({ key: 'a', code: 'KeyA', ctrlKey: true }), false)).toBe(null);
	});

	it('goes by the character on a Latin layout, and by the position on another', () => {
		// Dvorak: the key in QWERTY's V position types "k", and its V is elsewhere.
		expect(clipboardShortcut(key({ key: 'k', code: 'KeyV', ctrlKey: true }), false)).toBe(null);
		expect(clipboardShortcut(key({ key: 'v', code: 'Period', ctrlKey: true }), false)).toBe(
			'paste'
		);
		// Russian: the V position types "м".
		expect(clipboardShortcut(key({ key: 'м', code: 'KeyV', ctrlKey: true }), false)).toBe('paste');
	});
});

describe('isMacPlatform', () => {
	it('tells a Mac or an iPad from the rest', () => {
		expect(isMacPlatform({ platform: 'MacIntel', userAgent: '' })).toBe(true);
		expect(isMacPlatform({ platform: 'iPad', userAgent: '' })).toBe(true);
		expect(isMacPlatform({ platform: 'Win32', userAgent: '' })).toBe(false);
		expect(isMacPlatform({ platform: 'Linux x86_64', userAgent: '' })).toBe(false);
		expect(isMacPlatform(undefined)).toBe(false);
	});
});
