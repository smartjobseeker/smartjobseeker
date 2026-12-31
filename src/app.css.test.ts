import { readFileSync } from 'node:fs';
import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';

describe('dark: classes', () => {
	it('follow the theme picked in the app, not the system setting', async () => {
		const appCss = readFileSync('src/app.css', 'utf8');
		const variants = appCss.match(/^@custom-variant .*$/gm) ?? [];

		const { build } = await compile([...variants, '@tailwind utilities;'].join('\n'));
		const css = build(['dark:underline']);

		expect(css).toContain('.theme-dark');
		expect(css).not.toContain('prefers-color-scheme');
	});
});
