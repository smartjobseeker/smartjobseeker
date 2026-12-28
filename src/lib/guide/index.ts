/**
 * In-app user guide content.
 *
 * Sections are authored as markdown (single source of truth) and rendered at
 * /guide/[slug]. Add a section by dropping a .md file here, naming it in
 * sections.ts and importing it below. The assistant and connected apps read the
 * same text through the read_guide tool (server/mcp/call/read-guide.ts).
 */

import howItWorks from './how-it-works.md?raw';
import bestResults from './getting-the-best-results.md?raw';
import devices from './devices.md?raw';
import matching from './matching.md?raw';
import resumes from './resumes-and-cvs.md?raw';
import sharing from './sharing-your-cv.md?raw';
import interviewPrep from './interview-prep.md?raw';
import salaryPrep from './salary-prep.md?raw';
import assistant from './assistant.md?raw';
import connectedApps from './connected-apps.md?raw';
import usage from './usage.md?raw';
import yourData from './your-data.md?raw';
import faq from './faq.md?raw';
import gettingHelp from './getting-help.md?raw';
import { Marked } from 'marked';
import { GUIDE_SECTIONS, type GuideSlug } from './sections';

export { guideDescription, sectionMarkdown } from './sections';

export interface GuideSection {
	slug: GuideSlug;
	title: string;
	markdown: string;
}

const MARKDOWN: Record<GuideSlug, string> = {
	'how-it-works': howItWorks,
	'getting-the-best-results': bestResults,
	devices,
	matching,
	'resumes-and-cvs': resumes,
	'sharing-your-cv': sharing,
	'interview-prep': interviewPrep,
	'salary-prep': salaryPrep,
	assistant,
	'connected-apps': connectedApps,
	usage,
	'your-data': yourData,
	faq,
	'getting-help': gettingHelp
};

export const guideSections: GuideSection[] = GUIDE_SECTIONS.map((section) => ({
	...section,
	markdown: MARKDOWN[section.slug]
}));

export function getGuideSection(slug: string): GuideSection | undefined {
	return guideSections.find((s) => s.slug === slug);
}

/** The id a guide heading gets, so a link can point at it: "Fair-use limits" is `fair-use-limits`. */
export function headingId(html: string): string {
	return html
		.toLowerCase()
		.replace(/<[^>]*>/g, '')
		.replace(/&[a-z#0-9]+;/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

const guideMarked = new Marked({
	renderer: {
		heading({ tokens, depth }) {
			const inner = this.parser.parseInline(tokens);
			return `<h${depth} id="${headingId(inner)}">${inner}</h${depth}>\n`;
		}
	}
});

/**
 * A section's markdown as its page shows it. Every heading carries an id, so
 * a link such as `/guide/devices#fair-use-limits` lands on that part.
 */
export function renderGuideHtml(markdown: string): string {
	return guideMarked.parse(markdown, { async: false });
}
