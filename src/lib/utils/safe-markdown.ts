/**
 * Render untrusted markdown (e.g. LLM output) to HTML safe for `{@html ...}`.
 *
 * Scraped/LLM-generated text can contain raw HTML and dangerous URL schemes.
 * `marked`'s default renderer passes raw HTML through verbatim, so feeding its
 * output straight into `{@html}` is an XSS sink. This module uses an isolated
 * `Marked` instance (so other `marked()` call sites are unaffected) that:
 *   - escapes any raw HTML tokens to inert text, but for a bare `<br>`
 *     (`inertHtml`), and what `marked` takes for the inside of one (`safeText`),
 *   - allowlists URL schemes on links (http/https/mailto only), and
 *   - renders an image only when it is one of the app's own pictures: the
 *     reader's browser fetches an image signed in, and at once (SEC-068).
 *
 * Markdown formatting (bold, lists, code, http(s) links) still renders.
 */
import { Marked, type RendererObject, type Tokens } from 'marked';

export function escapeHtml(value: unknown): string {
	return String(value)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/**
 * Raw HTML (block and inline) as text, never live markup. A `<br>` with nothing
 * else in it is a line break: a table cell can't have one any other way, and the
 * text editor writes it there.
 */
export function inertHtml(token: { text?: string; raw?: string } | string): string {
	const raw = typeof token === 'string' ? token : (token.raw ?? token.text ?? '');
	return /^<br\s*\/?>$/i.test(raw.trim()) ? '<br>' : escapeHtml(raw);
}

/**
 * Text as `marked` escapes it, for every text. After a `<pre>`, `<code>`, `<kbd>`
 * or `<script>` it takes what follows as raw HTML and hands it over unescaped, so
 * an unfinished tag there came out as a live one (SEC-094). An entity that is
 * already written out stays as it is.
 */
export const safeText: NonNullable<RendererObject['text']> = function (token) {
	if ('tokens' in token && token.tokens) return this.parser.parseInline(token.tokens);
	return escapeHtml(token.text).replace(/&amp;(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);/g, '&$1;');
};

/** A picture as the public route serves it. */
const RENDITION_PATH = /^\/assets\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a markdown image source is one of our own renditions. */
export function isRenditionPath(src: string | null | undefined): boolean {
	return !!src && RENDITION_PATH.test(src.trim());
}

// Schemes allowed on links. An allowlist (rather than a denylist) is
// used deliberately — see safeUrl.
const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

export function safeUrl(href: string | null | undefined): string | null {
	if (!href) return null;
	// Browsers strip embedded tabs/newlines/other control chars before parsing a
	// URL, so a substring denylist is bypassable (e.g. "java\tscript:alert(1)"
	// becomes "javascript:..." in the browser). Strip those control chars first,
	// then resolve and allowlist the protocol. Resolving against a base keeps
	// relative links ("/jobs/12", "#section") and protocol-relative URLs working.
	// Private-use characters go too: markdown-diff.ts marks changed words with
	// them and takes them out afterwards, and one in front of `javascript:` made
	// it read as a relative link here (SEC-094).
	// eslint-disable-next-line no-control-regex -- stripping control chars is the point
	const cleaned = href.replace(/[\x00-\x1f\x7f\uE000-\uF8FF]/g, '').trim();
	if (!cleaned) return null;
	let url: URL;
	try {
		url = new URL(cleaned, 'https://x.invalid/');
	} catch {
		return null;
	}
	if (!SAFE_PROTOCOLS.has(url.protocol)) return null;
	return cleaned;
}

const md = new Marked({
	renderer: {
		html: inertHtml,
		text: safeText,
		link(token: Tokens.Link) {
			const href = safeUrl(token.href);
			// Render the link's inner content through this same instance so any raw
			// HTML in the link text is escaped by the `html` renderer above (`this`
			// is the active renderer, contextually typed by marked).
			const inner = this.parser.parseInline(token.tokens);
			if (!href) return inner;
			return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
		},
		image(token: { href?: string; text?: string }) {
			const alt = escapeHtml(token.text ?? '');
			if (!isRenditionPath(token.href)) return alt;
			return `<img src="${escapeHtml(token.href!.trim())}" alt="${alt}">`;
		}
	}
});

/**
 * Parse untrusted markdown into XSS-safe HTML.
 *
 * `breaks` turns a single newline into a `<br>` instead of collapsing it into
 * the paragraph, which is off by default because that is what markdown means.
 * Text that was never written as markdown needs it on: a scraped job posting
 * uses bare newlines as line breaks, and rendering it without this reflows the
 * whole thing into a wall — a visible regression against the `whitespace-pre-wrap`
 * it replaced.
 */
export function renderSafeMarkdown(markdown: string, opts: { breaks?: boolean } = {}): string {
	return md.parse(markdown, { async: false, breaks: opts.breaks ?? false }) as string;
}
