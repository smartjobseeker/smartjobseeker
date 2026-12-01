/**
 * Render a blog post's markdown for its public page.
 *
 * The same rules as `safe-markdown.ts`, which the app uses for LLM output (raw
 * HTML escaped to inert text, links limited to http, https and mailto), plus
 * three that only a public page needs:
 *
 * - **Links say they are user content.** Every link carries `rel="ugc"`, and
 *   `nofollow` too unless the post may be indexed. A noindex page whose links
 *   pass nothing is worth nothing to a spammer and as much as ever to a job
 *   seeker linking it from a CV; see planning/BLOG.md, Decisions.
 * - **Images come from the media library.** Only our own renditions
 *   (`/assets/<id>`) render as images. Anything else would hotlink whatever
 *   was pasted, and a tracking pixel in a post logs every reader; it renders
 *   as its alt text instead.
 * - **Headings start at h2.** The post's title is the page's h1.
 */
import { Marked, type Tokens } from 'marked';
import { escapeHtml, safeUrl } from './safe-markdown';

/** A media library rendition as the public route serves it. */
const RENDITION_PATH = /^\/assets\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a markdown image source is one of our own renditions. */
export function isRenditionPath(src: string | null | undefined): boolean {
	return !!src && RENDITION_PATH.test(src.trim());
}

function instance(indexable: boolean): Marked {
	const rel = indexable ? 'ugc noopener' : 'ugc nofollow noopener';
	return new Marked({
		renderer: {
			html(token: { text?: string; raw?: string } | string) {
				const raw = typeof token === 'string' ? token : (token.raw ?? token.text ?? '');
				return escapeHtml(raw);
			},
			heading(token: Tokens.Heading) {
				const level = Math.min(6, token.depth + 1);
				return `<h${level}>${this.parser.parseInline(token.tokens)}</h${level}>\n`;
			},
			link(token: Tokens.Link) {
				const href = safeUrl(token.href);
				const inner = this.parser.parseInline(token.tokens);
				if (!href) return inner;
				return `<a href="${escapeHtml(href)}" rel="${rel}">${inner}</a>`;
			},
			image(token: { href?: string; text?: string }) {
				const alt = escapeHtml(token.text ?? '');
				if (!isRenditionPath(token.href)) return alt;
				return `<img src="${escapeHtml(token.href!.trim())}" alt="${alt}" loading="lazy">`;
			}
		}
	});
}

const indexed = instance(true);
const unindexed = instance(false);

/** Parse a post's markdown into HTML safe for `{@html}` on its public page. */
export function renderPostMarkdown(markdown: string, opts: { indexable: boolean }): string {
	return (opts.indexable ? indexed : unindexed).parse(markdown, { async: false }) as string;
}

/**
 * The post as plain text, for a meta description or a feed entry when the
 * post has no summary: markdown markers dropped, whitespace collapsed, cut at
 * a word boundary.
 */
export function plainExcerpt(markdown: string, max = 200): string {
	const text = markdown
		.replace(/```[\s\S]*?```/g, ' ')
		.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
		.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/[#>*_`~|-]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	if (text.length <= max) return text;
	const cut = text.slice(0, max);
	const space = cut.lastIndexOf(' ');
	return (space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd() + '…';
}
