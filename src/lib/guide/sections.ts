/**
 * The guide's sections by name, without their text.
 *
 * Apart from index.ts because that file imports the markdown with Vite's
 * `?raw`, which only Vite resolves. The MCP tool list names the sections too,
 * and it is loaded by the worker and by scripts under plain tsx.
 *
 * Order here is the order of the guide's sidebar.
 */
export const GUIDE_SECTIONS = [
	{ slug: 'how-it-works', title: 'How it works' },
	{ slug: 'getting-the-best-results', title: 'Getting the best results' },
	{ slug: 'devices', title: 'Devices & sharing' },
	{ slug: 'matching', title: 'Matching & emails' },
	{ slug: 'resumes-and-cvs', title: 'Resumes & CVs' },
	{ slug: 'sharing-your-cv', title: 'Sharing your CV' },
	{ slug: 'interview-prep', title: 'Interview prep' },
	{ slug: 'salary-prep', title: 'Salary prep' },
	{ slug: 'assistant', title: 'The AI assistant' },
	{ slug: 'connected-apps', title: 'Connecting your own AI' },
	{ slug: 'usage', title: 'Usage & costs' },
	{ slug: 'your-data', title: 'Your data' },
	{ slug: 'faq', title: 'FAQ & troubleshooting' },
	{ slug: 'getting-help', title: 'Getting help' }
] as const;

export type GuideSlug = (typeof GUIDE_SECTIONS)[number]['slug'];

export const GUIDE_SLUGS: readonly GuideSlug[] = GUIDE_SECTIONS.map((s) => s.slug);

export function isGuideSlug(slug: string): slug is GuideSlug {
	return (GUIDE_SLUGS as readonly string[]).includes(slug);
}

/**
 * A section's opening paragraph as plain text, for its search result and link
 * preview. Taken from the section itself, so the description cannot say
 * something the page does not.
 */
export function guideDescription(markdown: string, max = 160): string {
	const paragraph =
		markdown
			.split(/\n\s*\n/)
			.map((block) => block.trim())
			.find((block) => block && !/^(#|>|[-*] |\d+\. |\|)/.test(block)) ?? '';
	const text = paragraph
		.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
		.replace(/[*_`]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
	if (text.length <= max) return text;
	const cut = text.slice(0, max);
	return `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

/** What a server has that the guide, which ships with every one of them, can't know. */
export interface GuideServer {
	/** Where to write without signing in, on an instance that has an address. */
	supportEmail: string | null;
	/** It finds jobs for people by itself (server/job/job-picks.ts). */
	jobPicks: boolean;
}

/**
 * Keeps or drops what stands between `<!-- job-picks -->` and
 * `<!-- /job-picks -->`, each on a line of its own, and takes the marks out.
 */
export function withJobPicks(markdown: string, on: boolean): string {
	return markdown.replace(
		/<!-- job-picks -->\n\n([\s\S]*?)<!-- \/job-picks -->\n*/g,
		(_, part: string) => (on ? part : '')
	);
}

/**
 * A section as it reads on this server: without what this server doesn't do,
 * and Getting help ends with the support address where there is one.
 */
export function sectionMarkdown(slug: string, markdown: string, server: GuideServer): string {
	const text = withJobPicks(markdown, server.jobPicks);
	if (slug !== 'getting-help' || !server.supportEmail) return text;
	const { supportEmail } = server;
	return (
		`${text.trimEnd()}\n\n## By email\n\n` +
		`Can't sign in, or would rather write? Mail [${supportEmail}](mailto:${supportEmail}), ` +
		`from your account's address if you have one.\n`
	);
}
