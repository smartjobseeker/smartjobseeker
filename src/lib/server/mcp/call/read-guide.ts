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
	type GuideSlug
} from '#lib/guide/sections.ts';
import { ACTED_ON_AREAS, APP_AREAS } from '#lib/server/ai-chat/ability-manifest.ts';
import { supportAddress } from '#lib/server/support/address.ts';
import { absoluteUrl, type Args, fail, ok, type ReadActor, type ToolResult } from './result';

export async function readGuide(args: Args, key: ReadActor): Promise<ToolResult> {
	// Loaded when asked for, never at the top: the guide imports its markdown
	// with Vite's `?raw`, and this module is also loaded under plain tsx, where
	// nothing resolves that.
	const { getGuideSection } = await import('#lib/guide/index.ts');
	return guideAnswer(args.section, (slug) => getGuideSection(slug)!.markdown, {
		supportEmail: supportAddress(),
		// An outside client has no page to resolve "/profile/share" against. The
		// chat does: its reply is rendered inside the app.
		link: key.listing ? absoluteUrl : undefined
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
	options: { supportEmail?: string | null; link?: (path: string) => string } = {}
): ToolResult {
	const link = options.link ?? ((path: string) => path);

	if (section === undefined || section === null || section === '') {
		return ok(
			[
				'The guide, by section. Read one with its "section":',
				...GUIDE_SECTIONS.map(
					({ slug, title }) =>
						`- ${slug}: ${title} (${link(`/guide/${slug}`)}). ${headings(markdownOf(slug)).join(' · ')}`
				),
				'',
				'The pages of the app:',
				...[...ACTED_ON_AREAS, ...APP_AREAS].map(
					(area) => `- ${area.name} (${link(area.path)}): ${area.what}`
				)
			].join('\n')
		);
	}

	const slug = String(section);
	if (!isGuideSlug(slug)) {
		return fail(`The guide has no section "${slug}". Its sections: ${GUIDE_SLUGS.join(', ')}.`);
	}

	const markdown = sectionMarkdown(slug, markdownOf(slug), options.supportEmail ?? null);
	return ok(
		`From the guide (${link(`/guide/${slug}`)}):\n\n` +
			markdown.replace(/\]\((\/[^)\s]*)\)/g, (_, path: string) => `](${link(path)})`).trim()
	);
}
