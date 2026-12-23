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
	{ slug: 'matching', title: 'Matching & alerts' },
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

/**
 * A section as it reads on this server: Getting help ends with the support
 * address, on an instance that has one. The guide ships with every instance,
 * so the address cannot be in the markdown.
 */
export function sectionMarkdown(
	slug: string,
	markdown: string,
	supportEmail: string | null
): string {
	if (slug !== 'getting-help' || !supportEmail) return markdown;
	return (
		`${markdown.trimEnd()}\n\n## By email\n\n` +
		`Can't sign in, or would rather write? Mail [${supportEmail}](mailto:${supportEmail}), ` +
		`from your account's address if you have one.\n`
	);
}
