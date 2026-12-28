import { Marked, type Token, type Tokens } from 'marked';
import { htmlToText } from '#lib/utils/html-to-text.ts';
import { escapeHtml, safeUrl } from '#lib/utils/safe-markdown.ts';

/**
 * The tags the editor knows. Any other between angle brackets is what somebody typed
 * ("<hiring manager>"), which it shows as it is.
 */
const HTML_TAGS = new Set(
	(
		'a abbr address area article aside audio b base bdi bdo blockquote body br button canvas ' +
		'caption cite code col colgroup data datalist dd del details dfn dialog div dl dt em ' +
		'embed fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr ' +
		'html i iframe img input ins kbd label legend li link main map mark menu meta meter nav ' +
		'noscript object ol optgroup option output p param picture pre progress q rp rt ruby s ' +
		'samp script search section select slot small source span strong style sub summary sup ' +
		'svg circle clippath defs ellipse foreignobject g image line lineargradient mask path ' +
		'polygon polyline radialgradient rect stop switch symbol textpath tspan use table tbody ' +
		'td template textarea tfoot th thead time title tr track u ul var video w'
	).split(' ')
);

const ONLY_COMMENTS = /^\s*(?:<!--(?:(?!-->)[\s\S])*-->\s*)+$/;
const isTyped = (html: string) =>
	[...html.matchAll(/<\/?([a-z][\w-]*)/gi)].some(
		([, name]) => !name.includes('-') && !HTML_TAGS.has(name.toLowerCase())
	);

/** Elements whose words the editor leaves out. */
const HIDDEN = 'head|noscript|object|script|style|template|title';
const HIDDEN_START = new RegExp(`^<(${HIDDEN})\\b`, 'i');
const HIDDEN_ELEMENT = new RegExp(`<(${HIDDEN})\\b[\\s\\S]*?(?:</\\1\\s*>|$)`, 'gi');
const COMMENT = /<!--[\s\S]*?(?:-->|$)|<[!?][^>]*(?:>|$)/g;
const TAG = /<(\/?[a-z][\w-]*)(?:"[^"]*"|'[^']*'|[^'">])*>/gi;

/** A piece of HTML in the text, cut to the words of it the editor shows. */
function shownHtml(html: string): string {
	if (ONLY_COMMENTS.test(html) || isTyped(html)) return escapeHtml(html);
	return (
		html
			.replace(COMMENT, '')
			.replace(HIDDEN_ELEMENT, '')
			// An attribute can hold words too.
			.replace(TAG, '<$1>')
			.replace(/<(?!\/?[\w-]+>)[\s\S]*$/, '')
	);
}

/** Inline, an element is its tags with the words between them as tokens of their own. */
function withoutHidden(tokens: Token[]): Token[] {
	const kept: Token[] = [];
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		const name = token.type === 'html' && !token.block && HIDDEN_START.exec(token.raw)?.[1];
		if (name) {
			const end = new RegExp(`^</${name}\\b`, 'i');
			const closing = tokens.findIndex((t, j) => j > i && t.type === 'html' && end.test(t.raw));
			if (closing !== -1) i = closing;
			continue;
		}
		if ('tokens' in token && token.tokens) token.tokens = withoutHidden(token.tokens);
		if (token.type === 'list')
			for (const item of token.items) item.tokens = withoutHidden(item.tokens);
		kept.push(token);
	}
	return kept;
}

const md = new Marked({
	breaks: true,
	hooks: { processAllTokens: withoutHidden },
	renderer: {
		html: ({ raw }: Tokens.HTML | Tokens.Tag) => shownHtml(raw),
		link(token: Tokens.Link) {
			const inner = this.parser.parseInline(token.tokens);
			const href = safeUrl(token.href);
			return href ? `<a href="${escapeHtml(href)}">${inner}</a>` : inner;
		}
	}
});

/**
 * A letter or an answer as it goes on the clipboard: plain text, for a form's text
 * box or a mail. They are kept as markdown, whose signs would be pasted along. Lists
 * keep their dashes and numbers, and a link its address.
 *
 * A single newline stays one (`breaks`), as the editor shows it.
 *
 * The page shows a text through the editor, which leaves some HTML out. What it leaves
 * out is left out here too, so that nobody pastes words they never saw (SEC-070). The
 * stored text is not touched. copy-text.svelte.test.ts holds the two together.
 */
export const copyText = (markdown: string): string =>
	htmlToText(md.parse(markdown, { async: false }) as string);
