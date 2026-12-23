import { hasChildren, isTag, isText, type ParentNode } from 'domhandler';
import { loadHtml } from '../html/load';

const BLOCK = new Set([
	'p',
	'div',
	'section',
	'article',
	'header',
	'footer',
	'ul',
	'ol',
	'li',
	'br',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'tr',
	'table',
	'blockquote',
	'pre',
	'hr',
	'dt',
	'dd'
]);

/**
 * Posting HTML to plain text, keeping the line structure a reader sees: block
 * elements end a line, list items get a dash, runs of blank lines collapse.
 * This is what `ats_postings.content_text` holds and what the tsvector and the
 * extraction prompt read, so it must be the whole posting and nothing else.
 */
export function htmlToText(html: string | null | undefined): string {
	if (!html) return '';
	const $ = loadHtml(`<body>${html}</body>`);
	$('script, style, noscript, iframe, svg').remove();
	return $('body')
		.toArray()
		.map(textWithLines)
		.join('')
		.replace(/\u00a0/g, ' ')
		.replace(/[ \t]+/g, ' ')
		.replace(/ *\n */g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/**
 * The text inside a node, with a line break around each block element. Written
 * out in one walk: putting the breaks into the page with cheerio looks every
 * element up among its siblings, which took seconds on a long flat page.
 */
function textWithLines(root: ParentNode): string {
	let text = '';
	// What is still to be written, last first: a node, or text that ends one.
	const todo: (ParentNode['children'][number] | string)[] = [...root.children].reverse();
	const enter = (node: ParentNode) => {
		for (let i = node.children.length - 1; i >= 0; i--) todo.push(node.children[i]);
	};
	for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
		if (typeof next === 'string') text += next;
		else if (isText(next)) text += next.data;
		else if (isTag(next)) {
			const tag = next.name.toLowerCase();
			// A list item starts a line; the list around it ends the paragraph.
			if (tag === 'li') text += '\n- ';
			else if (BLOCK.has(tag)) {
				text += '\n';
				todo.push('\n');
			}
			enter(next);
		} else if (hasChildren(next)) enter(next);
	}
	return text;
}

/**
 * Greenhouse returns `content` with its HTML entity-escaped (`&lt;p&gt;`), so
 * it has to be decoded before it is HTML. Idempotent on already-plain HTML in
 * practice, since real postings do not carry literal `&lt;` text.
 */
export function decodeEntities(s: string): string {
	return s
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&amp;/g, '&');
}
