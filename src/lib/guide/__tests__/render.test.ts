/**
 * The guide as its pages render it: a link to a part of a page lands there.
 */
import { describe, expect, it } from 'vitest';
import { sectionMarkdown, withJobPicks } from '#lib/guide/sections.ts';
import { guideSections, headingId, renderGuideHtml } from '#lib/guide/index.ts';

describe('renderGuideHtml', () => {
	it('gives every heading an id made of its words', () => {
		const html = renderGuideHtml('## Fair-use limits\n\ntext\n\n### Pay & *perks*');
		expect(html).toContain('<h2 id="fair-use-limits">Fair-use limits</h2>');
		expect(html).toContain('<h3 id="pay-perks">Pay &amp; <em>perks</em></h3>');
	});

	it('keeps the rest of the markdown as marked renders it', () => {
		expect(renderGuideHtml('A [link](/guide/faq).')).toBe(
			'<p>A <a href="/guide/faq">link</a>.</p>\n'
		);
	});
});

describe('links between guide pages', () => {
	// Keyed by string: a link's target is whatever the markdown says, and a
	// slug that is no page should fail the check, not the type.
	const ids = new Map<string, Set<string>>(
		guideSections.map((s) => [
			s.slug,
			new Set([...renderGuideHtml(s.markdown).matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))
		])
	);
	const anchored = guideSections.flatMap((s) =>
		[...s.markdown.matchAll(/\]\(\/guide\/([a-z-]+)#([^)]+)\)/g)].map((m) => ({
			from: s.slug,
			to: m[1],
			anchor: m[2]
		}))
	);

	it('has anchored links to check', () => {
		expect(anchored.length).toBeGreaterThan(0);
	});

	it.each(anchored)('$from links to a heading $to#$anchor has', ({ to, anchor }) => {
		expect(ids.get(to)?.has(anchor)).toBe(true);
	});

	it('names headings the way headingId does', () => {
		expect(headingId('Fair-use limits')).toBe('fair-use-limits');
	});
});

describe('the parts for a server that finds jobs by itself', () => {
	const supportEmail = null;

	it.each([true, false])('leave no mark on any page (picks on: %s)', (jobPicks) => {
		for (const { slug, markdown } of guideSections) {
			expect(sectionMarkdown(slug, markdown, { supportEmail, jobPicks }), slug).not.toContain(
				'<!--'
			);
		}
	});

	it('are the only thing that goes', () => {
		const md = '# A\n\n<!-- job-picks -->\n\n## B\n\nb\n\n<!-- /job-picks -->\n\n## C\n';
		expect(withJobPicks(md, true)).toBe('# A\n\n## B\n\nb\n\n## C\n');
		expect(withJobPicks(md, false)).toBe('# A\n\n## C\n');
	});
});
