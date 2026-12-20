import { describe, expect, it, vi } from 'vitest';

vi.mock('../presentation-templates', () => ({
	loadTemplateOfKind: vi.fn(),
	loadTemplateOfKindById: vi.fn(),
	loadTemplatesOfKind: vi.fn(),
	isTemplateOwnedOfKind: vi.fn()
}));
vi.mock('#lib/server/utils/export-url-builder.ts', () => ({
	getBaseUrl: () => 'https://preview.example.com'
}));

import type { PortfolioTheme } from '#lib/portfolio-themes.ts';
import { withoutAppSiteUrl } from '../portfolio-themes';

const theme = (siteUrl?: string) =>
	({
		id: 1,
		slug: 'mine',
		name: 'Mine',
		config: { layout: 'showcase', siteUrl }
	}) as PortfolioTheme;

describe('withoutAppSiteUrl', () => {
	it('keeps a site on the owner’s own domain', () => {
		expect(withoutAppSiteUrl(theme('https://alexmorgan.dev/')).config.siteUrl).toBe(
			'https://alexmorgan.dev/'
		);
	});

	it('drops a site on the app’s own domain, its apex, www or a subdomain', () => {
		for (const url of [
			'https://preview.example.com/',
			'https://www.preview.example.com/',
			'https://example.com/',
			'https://www.example.com/',
			'https://alex.preview.example.com/'
		]) {
			expect(withoutAppSiteUrl(theme(url)).config).not.toHaveProperty('siteUrl');
		}
	});

	it('reads the app’s address from the config by default, and leaves a theme without a site alone', () => {
		expect(withoutAppSiteUrl(theme('https://preview.example.com')).config).not.toHaveProperty(
			'siteUrl'
		);
		const plain = theme();
		expect(withoutAppSiteUrl(plain)).toBe(plain);
	});
});
