/**
 * How the app itself works: the user guide, and the map of its pages.
 *
 * The one read that is about the product and not about the applicant, so it
 * takes no profile and opens no row. Without it both clients knew that /guide
 * exists and could not say what is in it, and answered "why won't my device
 * connect?" from what a model supposes about apps like this one.
 */
import {
	GUIDE_SECTIONS,
	GUIDE_SLUGS,
	isGuideSlug,
	sectionMarkdown,
	withJobPicks,
	type GuideSlug
} from '#lib/guide/sections.ts';
import { ACTED_ON_AREAS, APP_AREAS } from '#lib/server/ai-chat/ability-manifest.ts';
import { jobPicksOn } from '#lib/server/job/job-picks.ts';
import { supportAddress } from '#lib/server/support/address.ts';
import { AGENT_GUIDE_SLUGS, AGENT_GUIDES, agentGuide } from '../agent-guides';
import { absoluteUrl, type Args, fail, ok, type ReadActor, type ToolResult } from './result';

export async function readGuide(args: Args, key: ReadActor): Promise<ToolResult> {
	// Loaded when asked for, never at the top: the guide imports its markdown
	// with Vite's `?raw`, and this module is also loaded under plain tsx, where
	// nothing resolves that.
	const { getGuideSection } = await import('#lib/guide/index.ts');
	return guideAnswer(args.section, (slug) => getGuideSection(slug)!.markdown, {
		supportEmail: supportAddress(),
		jobPicks: jobPicksOn(),
		// An outside client has no page to resolve "/profile/share" against. The
		// chat does: its reply is rendered inside the app.
		link: key.listing ? absoluteUrl : undefined,
		// Only for a reader that has the tools they name.
		forAgents: !!key.listing && key.scope !== 'read'
	});
}

/** What a section covers: its own headings, which say more than its first line does. */
function headings(markdown: string): string[] {
	return [...markdown.matchAll(/^## (.+)$/gm)].map((match) => match[1].trim());
}

/**
 * The answer, given the guide's text. Apart from `readGuide` so that a script
 * outside Vite can hand it the same files read from disk.
 */
export function guideAnswer(
	section: unknown,
	markdownOf: (slug: GuideSlug) => string,
	options: {
		supportEmail?: string | null;
		/** This server finds jobs by itself, so the texts about that stay in. */
		jobPicks?: boolean;
		link?: (path: string) => string;
		/** Also offer the ones written for an outside agent (agent-guides.ts). */
		forAgents?: boolean;
	} = {}
): ToolResult {
	const link = options.link ?? ((path: string) => path);
	const jobPicks = options.jobPicks ?? false;

	if (section === undefined || section === null || section === '') {
		return ok(
			[
				'The guide, by section. Read one with its "section":',
				...GUIDE_SECTIONS.map(
					({ slug, title }) =>
						`- ${slug}: ${title} (${link(`/guide/${slug}`)}). ${headings(withJobPicks(markdownOf(slug), jobPicks)).join(' · ')}`
				),
				...(options.forAgents
					? [
							'',
							'For you rather than the applicant, read the same way:',
							...AGENT_GUIDE_SLUGS.map((slug) => `- ${slug}: ${AGENT_GUIDES[slug].title}`)
						]
					: []),
				'',
				'The pages of the app:',
				...[...ACTED_ON_AREAS, ...APP_AREAS].map(
					(area) => `- ${area.name} (${link(area.path)}): ${area.what}`
				)
			].join('\n')
		);
	}

	const linked = (markdown: string) =>
		markdown.replace(/\]\((\/[^)\s]*)\)/g, (_, path: string) => `](${link(path)})`).trim();

	const slug = String(section);
	const forAgents = options.forAgents ? agentGuide(slug) : undefined;
	if (forAgents) return ok(linked(withJobPicks(forAgents.markdown, jobPicks)));
	if (!isGuideSlug(slug)) {
		const slugs = [...GUIDE_SLUGS, ...(options.forAgents ? AGENT_GUIDE_SLUGS : [])];
		return fail(`The guide has no section "${slug}". Its sections: ${slugs.join(', ')}.`);
	}

	const markdown = sectionMarkdown(slug, markdownOf(slug), {
		supportEmail: options.supportEmail ?? null,
		jobPicks
	});
	return ok(`From the guide (${link(`/guide/${slug}`)}):\n\n` + linked(markdown));
}
