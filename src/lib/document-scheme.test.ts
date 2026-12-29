import { describe, expect, it } from 'vitest';
import { documentScheme, pageTheme } from './document-scheme.ts';

describe('pageTheme', () => {
	it('reads the theme app.html puts on <html>', () => {
		expect(pageTheme('theme-dark')).toBe('dark');
		expect(pageTheme('js theme-dark other')).toBe('dark');
		expect(pageTheme('theme-light')).toBe('light');
	});

	it('is light when no theme is named', () => {
		expect(pageTheme('')).toBe('light');
		expect(pageTheme('theme-darker')).toBe('light');
	});
});

describe('documentScheme', () => {
	it("follows the app's theme without a pick", () => {
		expect(documentScheme(null, 'dark')).toBe('dark');
		expect(documentScheme(null, 'light')).toBe('light');
	});

	it("follows the app's theme on auto", () => {
		expect(documentScheme('auto', 'dark')).toBe('dark');
		expect(documentScheme('auto', 'light')).toBe('light');
	});

	it("puts the reader's pick over the app's theme", () => {
		expect(documentScheme('light', 'dark')).toBe('light');
		expect(documentScheme('dark', 'light')).toBe('dark');
	});
});
