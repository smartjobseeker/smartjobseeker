import * as cheerio from 'cheerio';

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
	const $ = cheerio.load(`<body>${html}</body>`);
	$('script, style, noscript, iframe, svg').remove();
	$('li').each((_, el) => {
		$(el).prepend('- ');
	});
	$('*').each((_, el) => {
		if (el.type !== 'tag') return;
		const tag = el.tagName.toLowerCase();
		// A list item starts a line; the list around it ends the paragraph.
		if (tag === 'li') $(el).before('\n');
		else if (BLOCK.has(tag)) $(el).before('\n').after('\n');
	});
	return $('body')
		.text()
		.replace(/\u00a0/g, ' ')
		.replace(/[ \t]+/g, ' ')
		.replace(/ *\n */g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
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
