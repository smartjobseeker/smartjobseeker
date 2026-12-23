import { error, redirect } from '@sveltejs/kit';
import { marked } from 'marked';
import { getGuideSection, guideDescription, sectionMarkdown } from '#lib/guide/index.ts';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ params, parent }) => {
	// The page was "Credits" until 2026-11-13; keep its old links working.
	if (params.slug === 'credits') redirect(301, '/guide/usage');
	const section = getGuideSection(params.slug);
	if (!section) {
		error(404, 'Guide section not found');
	}
	// Content is authored by us (trusted), so rendering its HTML is safe.
	const { supportEmail } = await parent();
	const markdown = sectionMarkdown(section.slug, section.markdown, supportEmail);
	const html = marked.parse(markdown, { async: false });
	return {
		slug: section.slug,
		title: section.title,
		description: guideDescription(section.markdown),
		html
	};
};
