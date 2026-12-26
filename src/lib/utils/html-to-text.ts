/**
 * Plain text read off the app's own HTML: the text part of a mail, and a letter or
 * an answer on its way to the clipboard (`copyText`).
 *
 * A mail with an empty text part reads as blank in a program that shows text
 * only, and some filters score it as spam. Every mail here is written as HTML,
 * so the text is derived from it: what a reader of the HTML sees, with each
 * link's address written out after its words, since plain text has nowhere
 * else to put it.
 *
 * This reads the HTML the app writes itself, not HTML from outside: one
 * scan over the tags, no parser. Text inside `<pre>`, or inside an element
 * styled `white-space: pre…`, keeps its line breaks, as it does on screen.
 * Everything else collapses its whitespace the way a browser does.
 */

/** Paragraph and line breaks, as marks until the end, where they become newlines. */
const PARA = '\u0001';
const LINE = '\u0002';
/**
 * A `<br>`: a line break that counts, so two make a blank line. The end or
 * start of a block is a LINE, and any number of those in a row is one break.
 */
const BR = '\u0004';
/** Between two table cells: two spaces, unless the row ends there. */
const CELL = '\u0003';
const ANY_MARK = `${PARA}${LINE}${BR}${CELL}`;
const ENDS_IN_GAP = new RegExp(`[\\s${ANY_MARK}]$`);
const MARKS = new RegExp(`[${ANY_MARK}]`, 'g');

const PARAGRAPH_TAGS = new Set([
	'p',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'table',
	'blockquote',
	'ul',
	'ol',
	'pre',
	'hr'
]);
const LINE_TAGS = new Set(['div', 'tr', 'li']);
const CELL_TAGS = new Set(['td', 'th']);
/** Elements whose content is never shown. */
const HIDDEN_TAGS = new Set(['head', 'style', 'script', 'title']);
const VOID_TAGS = new Set(['br', 'hr', 'img', 'meta', 'link', 'input', 'wbr']);

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' ',
	mdash: '—',
	ndash: '–',
	hellip: '…',
	middot: '·',
	rsquo: '’',
	lsquo: '‘',
	rdquo: '”',
	ldquo: '“',
	euro: '€',
	copy: '©'
};

export function decodeEntities(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
		if (name[0] === '#') {
			const code =
				name[1] === 'x' || name[1] === 'X'
					? parseInt(name.slice(2), 16)
					: parseInt(name.slice(1), 10);
			return Number.isFinite(code) && code > 0 && code <= 0x10ffff
				? String.fromCodePoint(code)
				: whole;
		}
		return ENTITIES[name.toLowerCase()] ?? whole;
	});
}

function attribute(attrs: string, name: string): string | null {
	const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs);
	if (!match) return null;
	return decodeEntities(match[2] ?? match[3] ?? match[4] ?? '');
}

/** What a link adds after its words: its address, unless the words already are it. */
function linkSuffix(href: string, label: string): string {
	const target = href.trim();
	if (!target || target.startsWith('#') || /^javascript:/i.test(target)) return '';
	// A mail address is shown bare, without the subject a mailto: link can carry.
	const shown = /^mailto:/i.test(target) ? target.slice(7).split('?')[0] : target;
	if (!label) return shown;
	if (label === target || label === shown) return '';
	return ` (${shown})`;
}

export function htmlToText(html: string): string {
	let out = '';
	/** Open elements that keep whitespace, by tag, counted so nesting closes right. */
	const pre: string[] = [];
	const inline: Array<{ name: string; spaced: boolean }> = [];
	const hidden: string[] = [];
	const links: Array<{ href: string; start: number }> = [];
	const lists: Array<{ ordered: boolean; n: number }> = [];

	const emitText = (raw: string) => {
		if (hidden.length > 0 || !raw) return;
		const text = pre.length > 0 ? raw.replace(/\r\n?/g, '\n') : raw.replace(/\s+/g, ' ');
		out += decodeEntities(text);
	};

	const tag =
		/<!--[\s\S]*?-->|<!\w[^>]*>|<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
	let last = 0;
	for (let m = tag.exec(html); m; m = tag.exec(html)) {
		emitText(html.slice(last, m.index));
		last = tag.lastIndex;
		if (!m[2]) continue; // a comment or a doctype

		const closing = m[1] === '/';
		const name = m[2].toLowerCase();
		const attrs = m[3] ?? '';
		const selfClosing = VOID_TAGS.has(name) || /\/\s*$/.test(attrs);

		if (HIDDEN_TAGS.has(name)) {
			if (closing) hidden.pop();
			else if (!selfClosing) hidden.push(name);
			continue;
		}
		if (hidden.length > 0) continue;

		const style = closing ? '' : (attribute(attrs, 'style') ?? '');
		// A pill or a button stands apart on screen, though nothing in the
		// source separates it from the next: a space does that here.
		const space = () => {
			if (!ENDS_IN_GAP.test(out)) out += ' ';
		};
		if (!closing && !selfClosing) {
			const spaced = /display\s*:\s*inline-(block|flex)/i.test(style);
			// A same-named element inside one goes on the stack too, so its end
			// is not taken for the outer one's.
			if (spaced || inline[inline.length - 1]?.name === name) inline.push({ name, spaced });
			if (spaced) space();
		} else if (closing && inline[inline.length - 1]?.name === name) {
			if (inline.pop()?.spaced) space();
		}

		if (!closing && !selfClosing) {
			if (name === 'pre' || /white-space\s*:\s*pre/i.test(style)) pre.push(name);
			else if (pre.length > 0 && pre[pre.length - 1] === name) pre.push(name);
		} else if (closing && pre.length > 0 && pre[pre.length - 1] === name) {
			pre.pop();
		}

		if (name === 'a') {
			if (!closing) {
				links.push({ href: attribute(attrs, 'href') ?? '', start: out.length });
			} else {
				const link = links.pop();
				if (link) {
					const label = out.slice(link.start).replace(MARKS, ' ').replace(/\s+/g, ' ').trim();
					const suffix = linkSuffix(link.href, label);
					// "View all matches (…)", not "View all matches  (…)".
					if (suffix.startsWith(' ')) out = out.replace(/ +$/, '');
					out += suffix;
				}
			}
			continue;
		}

		if (name === 'img' && !closing) {
			const alt = attribute(attrs, 'alt');
			if (alt) out += alt;
			continue;
		}

		if (name === 'ol' || name === 'ul') {
			if (closing) lists.pop();
			else lists.push({ ordered: name === 'ol', n: 0 });
		}
		if (name === 'li' && !closing) {
			const list = lists[lists.length - 1];
			out += LINE + (list?.ordered ? `${++list.n}. ` : '- ');
			continue;
		}

		if (name === 'br') out += BR;
		else if (PARAGRAPH_TAGS.has(name)) out += PARA;
		else if (LINE_TAGS.has(name)) out += LINE;
		else if (CELL_TAGS.has(name) && closing) out += CELL;
	}
	emitText(html.slice(last));

	return (
		out
			// Spaces against a break are the source's indentation, not the text's.
			.replace(new RegExp(`[ \\t${CELL}]*([${PARA}${LINE}${BR}])[ \\t${CELL}]*`, 'g'), '$1')
			.replace(new RegExp(`[ \\t]*${CELL}[ \\t${CELL}]*`, 'g'), '  ')
			// A run of breaks: a paragraph if one is in it or it holds two counted
			// ones (a <br> or a newline of kept text), a single line otherwise.
			.replace(new RegExp(`[${PARA}${LINE}${BR}\\n]+`, 'g'), (run) => {
				const counted = run.replace(new RegExp(`[^${BR}\\n]`, 'g'), '').length;
				return run.includes(PARA) || counted >= 2 ? '\n\n' : '\n';
			})
			.replace(/[ \t]+$/gm, '')
			.replace(/\n{3,}/g, '\n\n')
			.trim()
	);
}
