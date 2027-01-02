import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const css = readFileSync('src/routes/(app)/dashboard.css', 'utf8');

/** The colours a theme's block sets, by name without the `--dash-`. */
function theme(selector: string) {
	const start = css.indexOf(`${selector} {`);
	expect(start).toBeGreaterThan(-1);
	const block = css.slice(start, css.indexOf('}', start));
	return Object.fromEntries(
		[...block.matchAll(/--dash-([a-z-]+): (#[0-9a-f]{6});/g)].map(([, name, hex]) => [name, hex])
	);
}

/** WCAG's relative luminance. */
function luminance(hex: string) {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
	const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
	return (light + 0.05) / (dark + 0.05);
}

const TEXTS = ['text', 'text-secondary', 'text-muted'];
const BACKGROUNDS = ['bg', 'bg-inset', 'bg-hover', 'card'];

test.each(['.theme-light', '.theme-dark'])('text is readable on every background: %s', (name) => {
	const colours = theme(name);
	const tooFaint = TEXTS.flatMap((text) =>
		BACKGROUNDS.filter((bg) => !(contrast(colours[text], colours[bg]) >= 4.5)).map(
			(bg) => `${text} on ${bg}`
		)
	);
	expect(tooFaint).toEqual([]);
});
