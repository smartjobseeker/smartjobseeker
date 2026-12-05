/**
 * Portfolio themes: the `portfolio` kind of `presentation_templates`.
 *
 * A theme dresses the public profile site the way a document template dresses
 * a printed CV, and it is stored the same way: everything specific lives in
 * the row's `config` jsonb and its asset rows, so the repo ships a generic
 * renderer and no branding.
 *
 * Where it diverges from a document template is the part a print sheet has no
 * use for: section order, a light/dark choice, and the metadata a URL needs
 * when someone shares it. If those grow until they swamp what the two kinds
 * share, that is the signal to split the table after all — see the schema
 * comment on `presentation_templates`.
 */

import { isHexColour, type TemplateFont } from './presentation-templates';

/**
 * Sections a portfolio can show, in the order a fresh theme shows them.
 *
 * The ones that map onto profile tables render from live data. The narrative
 * ones have no column anywhere yet and render only once the profile has
 * something to put in them, so a theme may list a section the site then omits.
 */
export const PORTFOLIO_SECTIONS = [
	'header',
	'summary',
	'featured',
	'highlights',
	'work',
	'projects',
	'sideProjects',
	'skills',
	'education',
	'certificates',
	'languages',
	'references',
	'about'
] as const;
export type PortfolioSection = (typeof PORTFOLIO_SECTIONS)[number];

export function isPortfolioSection(value: string): value is PortfolioSection {
	return PORTFOLIO_SECTIONS.includes(value as PortfolioSection);
}

/** Asset slots a portfolio theme reads. Stored as `presentation_template_assets.key`. */
export interface PortfolioThemeAssets {
	/** Site logo, shown in the header. */
	logo?: string;
	/** Wide hero image behind the header. */
	hero?: string;
	/** Social preview image for shared links. */
	ogImage?: string;
	/** Site favicon. */
	favicon?: string;
	/** Portrait beside the About me. Showcase only; absent falls back to the profile photo. */
	photo?: string;
}

/**
 * Page structures a theme can pick. The layout is code; the theme only picks
 * one and fills in its values, so no theme carries markup of its own (a public
 * page rendering database content as HTML is the sink `svelte/no-at-html-tags`
 * exists to keep reviewed).
 *
 * - `basic`: one column of sections, the renderer every theme had first.
 * - `showcase`: a full-height header, an About me with the photo beside it,
 *   a band of quotes, the career as cards and a dark footer, with a light and
 *   dark palette and a visitor-facing switch between them.
 */
export const PORTFOLIO_LAYOUTS = ['basic', 'showcase'] as const;

/** Pictures the showcase can draw beside its header; see `headerArt`. */
export const HEADER_ARTS = ['trace', 'code'] as const;
export type HeaderArt = (typeof HEADER_ARTS)[number];

export function isHeaderArt(value: unknown): value is HeaderArt {
	return HEADER_ARTS.includes(value as HeaderArt);
}
export type PortfolioLayout = (typeof PORTFOLIO_LAYOUTS)[number];

export function isPortfolioLayout(value: string): value is PortfolioLayout {
	return PORTFOLIO_LAYOUTS.includes(value as PortfolioLayout);
}

/** The layout a theme renders with. Absent, or a value this build does not know, is `basic`. */
export function themeLayout(config: PortfolioThemeConfig): PortfolioLayout {
	return config.layout && isPortfolioLayout(config.layout) ? config.layout : 'basic';
}

/**
 * Colour roles the showcase layout paints with, named for what they do rather
 * than what colour they are, so a theme can be any colour at all.
 */
export const PALETTE_ROLES = [
	'text',
	'textOnDark',
	'highlight',
	'shade',
	'line',
	'surface',
	'surfaceRaised',
	'bright',
	'brightHover',
	'darkBand',
	'footer',
	'marker'
] as const;
export type PaletteRole = (typeof PALETTE_ROLES)[number];
export type PortfolioPalette = Partial<Record<PaletteRole, string>>;
export type PaletteScheme = 'light' | 'dark';

export const PALETTE_ROLE_LABELS: Record<PaletteRole, string> = {
	text: 'Text',
	textOnDark: 'Text on dark bands',
	highlight: 'Highlighted text',
	shade: 'Page background',
	line: 'Rules and borders',
	surface: 'Header background',
	surfaceRaised: 'Cards',
	bright: 'Buttons and headings',
	brightHover: 'Button hover, card borders',
	darkBand: 'Quotes band',
	footer: 'Footer',
	marker: 'Flag in the header picture'
};

/**
 * The showcase's own colours, used for any role a theme leaves unset. Neutral
 * on purpose: an applicant's colours are their theme's data, not this repo's.
 */
export const DEFAULT_PALETTE: Record<PaletteScheme, Record<PaletteRole, string>> = {
	light: {
		text: '#1f2937',
		textOnDark: '#f9fafb',
		highlight: '#4338ca',
		shade: '#e5e7eb',
		line: '#d1d5db',
		surface: '#f3f4f6',
		surfaceRaised: '#f9fafb',
		bright: '#4f46e5',
		brightHover: '#6366f1',
		darkBand: '#3730a3',
		footer: '#1e1b4b',
		marker: '#b45309'
	},
	dark: {
		text: '#e5e7eb',
		textOnDark: '#e5e7eb',
		highlight: '#f3f4f6',
		shade: '#111827',
		line: '#374151',
		surface: '#0b1120',
		surfaceRaised: '#1f2937',
		bright: '#6366f1',
		brightHover: '#818cf8',
		darkBand: '#0f0d2e',
		footer: '#05040f',
		marker: '#f59e0b'
	}
};

/**
 * One scheme's palette with every role filled: the theme's own value, else
 * its accent for the two roles an accent means, else the layout default.
 */
export function resolvePalette(
	config: PortfolioThemeConfig,
	scheme: PaletteScheme
): Record<PaletteRole, string> {
	const own = config.palette?.[scheme] ?? {};
	const accented: PortfolioPalette = isHexColour(config.accent)
		? { bright: config.accent, highlight: config.accent }
		: {};
	const resolved = { ...DEFAULT_PALETTE[scheme] };
	for (const role of PALETTE_ROLES) {
		// Hex or nothing: these go into a `style` attribute and a banner's
		// stylesheet as they are (see `templateFont`).
		const value = isHexColour(own[role]) ? own[role] : accented[role];
		if (value) resolved[role] = value;
	}
	return resolved;
}

/**
 * Both palettes as CSS custom properties, `--pf-light-text` and so on.
 *
 * Written as an inline style on the layout's root. An inline style cannot hold
 * a media query, so both schemes go in and the layout's stylesheet picks one
 * set onto the unprefixed names (`--pf-text`) by scheme, which is what lets
 * "follow the visitor's system setting" work before any script has run.
 */
export function paletteStyle(config: PortfolioThemeConfig): string {
	const parts: string[] = [];
	for (const scheme of ['light', 'dark'] as const) {
		const palette = resolvePalette(config, scheme);
		for (const role of PALETTE_ROLES)
			parts.push(`--pf-${scheme}-${cssName(role)}: ${palette[role]}`);
	}
	return parts.join('; ');
}

/** `surfaceRaised` -> `surface-raised`. */
export function cssName(role: PaletteRole): string {
	return role.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

export interface PortfolioThemeConfig {
	/** Page structure. Absent means `basic`, so a theme from before layouts renders as it did. */
	layout?: PortfolioLayout;
	/** Accent colour (links, rules, section markers). */
	accent?: string;
	fonts?: { heading?: TemplateFont; body?: TemplateFont };
	assets?: PortfolioThemeAssets;
	/**
	 * Which sections appear and in what order. Absent means every section in
	 * `PORTFOLIO_SECTIONS` order; a section the profile cannot fill is skipped
	 * at render time either way.
	 */
	sections?: PortfolioSection[];
	/**
	 * Roles that ended more than this many years ago print as one line each,
	 * under "Earlier roles". `never` prints every role in full. Absent is
	 * `DEFAULT_BRIEF_ROLES_AFTER_YEARS`; read it through `careerDetail`.
	 */
	briefRolesAfterYears?: number | 'never';
	/**
	 * How many of a full role's achievements print before a "show more", taken
	 * in the applicant's own order. `all` prints every one. Absent is
	 * `DEFAULT_ACHIEVEMENTS_PER_ROLE`; read it through `careerDetail`.
	 */
	achievementsPerRole?: number | 'all';
	/** Colour scheme the site renders in. Absent follows the visitor's system setting. */
	colorScheme?: 'light' | 'dark';
	/** File ref for the switcher thumbnail. */
	thumbnail?: string;
	/** Showcase colours per scheme. A role left out takes the layout's default. */
	palette?: Partial<Record<PaletteScheme, PortfolioPalette>>;
	/** Let visitors switch between light and dark. Showcase only. */
	schemeSwitcher?: boolean;
	/** Fade sections in on scroll. Showcase only. */
	animations?: boolean;
	/**
	 * Paint the logo in the palette's `bright` colour, using its shape as a
	 * mask, so a one-colour logo follows the scheme. Showcase only.
	 */
	logoTint?: boolean;
	/**
	 * Put the quotes on the page's own shade, in the body colour with accent
	 * marks, instead of a band in `darkBand`. Showcase only.
	 */
	plainQuotes?: boolean;
	/**
	 * A quiet picture beside the header, drawn in the palette: an agent's runs
	 * as an observability tool shows them (`trace`), or a code review as a
	 * minimap (`code`). Absent draws nothing. Showcase only.
	 */
	headerArt?: HeaderArt;
	/** Plain text above the contact details, once a visitor opens them. Showcase only. */
	contactIntro?: string;
	/**
	 * A line of plain text in the footer, such as a credit for the logo. Square
	 * brackets mark the words `footerNoteUrl` links ("Logo by [Vecteezy]");
	 * without them the whole line is the link. Showcase only; see `footerNoteParts`.
	 */
	footerNote?: string;
	/** Where `footerNote` links to; an http(s) URL or nothing. Showcase only. */
	footerNoteUrl?: string;
	/**
	 * Print the Business tab's company name, address, VAT ID and registration
	 * number in the footer, which nothing else public does. Showcase only; see
	 * server/profile/portfolio-business.ts.
	 */
	businessFooter?: boolean;
	/**
	 * Leave the street and postal code out of `businessFooter`'s address and print
	 * the city and country only: the numbers an invoice needs, without a home
	 * address on a public page. Most freelancers work from home.
	 */
	businessCityOnly?: boolean;
	/** A heading per section in place of the layout's own. Plain text; showcase only. */
	titles?: Partial<Record<PortfolioSection, string>>;
	/**
	 * Give the career a page of its own that only a portfolio share link opens,
	 * and keep the public page to the introduction and the featured projects.
	 * Showcase only; see `hasPrivateCv`.
	 */
	privateCv?: boolean;
	/**
	 * The address the site is published at, such as a domain of its own. The
	 * canonical link and og:url point there; absent, they point at the app's
	 * /p/<slug>/portfolio. An http(s) URL or nothing; see $lib/portfolio-seo.ts.
	 */
	siteUrl?: string;
}

export interface PortfolioTheme {
	id: number;
	name: string;
	slug: string;
	config: PortfolioThemeConfig;
}

/**
 * Every section, in the order the showcase shows them by default: the
 * introduction (header, about) first and the career after it. Selected work
 * comes straight after About me and the quotes after it, so a visitor sees the
 * work before the praise and the quotes read as backing for what they just
 * saw. The site it was ported from had the quotes first (changed 2026-11-10).
 */
export const SHOWCASE_SECTIONS: readonly PortfolioSection[] = [
	'header',
	'about',
	'featured',
	'references',
	'summary',
	'highlights',
	'skills',
	'work',
	'projects',
	'education',
	'sideProjects',
	'certificates',
	'languages'
];

/** Sections this theme shows, in order, defaulting to all of them in its layout's order. */
export function themeSections(config: PortfolioThemeConfig): PortfolioSection[] {
	const chosen = config.sections?.filter(isPortfolioSection);
	if (chosen?.length) return chosen;
	return themeLayout(config) === 'showcase' ? [...SHOWCASE_SECTIONS] : [...PORTFOLIO_SECTIONS];
}

/** The default section order for a layout, which the editor stores as "absent". */
export function defaultSections(layout: PortfolioLayout): readonly PortfolioSection[] {
	return layout === 'showcase' ? SHOWCASE_SECTIONS : PORTFOLIO_SECTIONS;
}

/*
 * The site's pages.
 *
 * A showcase can keep its career off the public page (`privateCv`). The
 * public page is then the introduction and the projects the applicant
 * featured, and the rest of the career is a page of its own, `/cv`, which
 * only a portfolio share link opens (server/profile/portfolio-key.ts). The
 * public page's data carries none of it either (`homePageProfile`), or the
 * page source would publish what the page keeps back. Without `privateCv`
 * the site is one page, as it always was.
 */

/** Which page a renderer draws: the whole site on one page, or one of the two halves. */
export type PortfolioPage = 'site' | 'home' | 'cv';

/** The sections the public page keeps when the career has a page of its own. */
export const HOME_SECTIONS: ReadonlySet<PortfolioSection> = new Set<PortfolioSection>([
	'header',
	'about',
	'references',
	'featured'
]);

/** Whether this theme gives the career a private page of its own. */
export function hasPrivateCv(config: PortfolioThemeConfig): boolean {
	return themeLayout(config) === 'showcase' && config.privateCv === true;
}

/** The sections one page shows, in the theme's order. */
export function pageSections(
	config: PortfolioThemeConfig,
	page: PortfolioPage
): PortfolioSection[] {
	const sections = themeSections(config);
	if (page === 'site') return sections;
	return sections.filter((section) => HOME_SECTIONS.has(section) === (page === 'home'));
}

/*
 * How much of the career a site prints in full.
 *
 * A site that printed the whole profile read as a CV pasted into a web page:
 * every role back to the first job with every achievement, and every project's
 * full write-up, about 5,500 words on the profile that asked for this
 * (2026-11-09). So by default the old roles shrink to a line, a recent role
 * shows its first few achievements, and the projects the applicant features
 * (`featured` on the project) open the career under Selected work while the
 * rest are listed briefly. See site-lists.ts.
 */

/** Roles that ended longer ago than this print as one line, unless a theme says otherwise. */
export const DEFAULT_BRIEF_ROLES_AFTER_YEARS = 10;
/**
 * A full role's achievements printed before "show more", unless a theme says
 * otherwise. Four rather than three: the showcase sets them two to a row, and
 * three left the third alone on its row under every role.
 */
export const DEFAULT_ACHIEVEMENTS_PER_ROLE = 4;

/** The choices the editor offers. */
export const BRIEF_ROLES_AFTER_YEARS_OPTIONS = [5, 10, 15, 20, 'never'] as const;
export const ACHIEVEMENTS_PER_ROLE_OPTIONS = [1, 2, 3, 4, 5, 'all'] as const;

export interface CareerDetail {
	briefRolesAfterYears: number | 'never';
	achievementsPerRole: number | 'all';
}

/** A theme's career settings, defaults filled in; a stored value that makes no sense reads as the default. */
export function careerDetail(config: PortfolioThemeConfig): CareerDetail {
	const years = config.briefRolesAfterYears;
	const perRole = config.achievementsPerRole;
	return {
		briefRolesAfterYears:
			years === 'never' || (Number.isInteger(years) && (years as number) > 0)
				? (years as number | 'never')
				: DEFAULT_BRIEF_ROLES_AFTER_YEARS,
		achievementsPerRole:
			perRole === 'all' || (Number.isInteger(perRole) && (perRole as number) >= 0)
				? (perRole as number | 'all')
				: DEFAULT_ACHIEVEMENTS_PER_ROLE
	};
}

/**
 * The footer note split around its linked words: the first `[...]` in it, or
 * the whole note when it has none. The brackets themselves never print.
 */
export function footerNoteParts(note: string): { before: string; link: string; after: string } {
	const marked = /^([^[]*)\[([^\]]+)\](.*)$/.exec(note);
	if (!marked) return { before: '', link: note, after: '' };
	return { before: marked[1], link: marked[2], after: marked[3] };
}
