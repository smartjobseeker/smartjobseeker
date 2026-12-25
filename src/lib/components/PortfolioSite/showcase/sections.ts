/** The sections of a showcase page: their headings, and which are bands and which are cards. */
import type { PortfolioSection } from '#lib/portfolio-themes.ts';

export const DEFAULT_TITLES: Record<PortfolioSection, string> = {
	header: '',
	summary: 'Summary',
	featured: 'Selected Work',
	highlights: 'Highlights',
	work: 'Professional Experience',
	projects: 'Projects',
	sideProjects: 'Side Projects',
	skills: 'Skills',
	education: 'Education',
	certificates: 'Certificates',
	languages: 'Languages',
	references: 'What People Say',
	about: 'About me'
};

/** The heading of a section: the theme's own, or the default. */
export type SectionTitle = (section: PortfolioSection) => string;

/** Full-width sections; everything else is a card in the column between them. */
export const BANDS: ReadonlySet<PortfolioSection> = new Set([
	'header',
	'about',
	'references',
	'featured'
]);

export type Block =
	{ kind: 'band'; section: PortfolioSection } | { kind: 'cards'; sections: PortfolioSection[] };
