/**
 * HTML to plain text, in one pass over the input.
 *
 * Three places turned HTML into text with a chain of regular expressions: an
 * uploaded `.html` file, the body of a mail to the verification relay and the
 * body of a mail to the support address. Each chain held the same two
 * patterns, `<script[^>]*>[\s\S]*?</script>` and `<[^>]+>`, and both take time
 * that grows with the square of the input when the closing half never comes:
 * every `<` starts a search that runs to the end of the text and fails. A
 * 200 KB file of `<` characters held the server for 43 seconds, and a megabyte
 * would have held it for a quarter of an hour, with every other request
 * waiting behind it.
 *
 * This reads the text once instead. A search that fails is never repeated:
 * when no `>` is left there is no tag left either, and the rest is text; when
 * no `</script` is left, no later `<script>` can be closed.
 *
 * It is a text extractor and not a sanitizer. What comes out is plain text for
 * a prompt, a search index or a mail body, and it must be escaped like any
 * other text wherever it is shown.
 */

export interface HtmlToTextOptions {
	/** Elements whose closing tag ends a line. `<br>` always does. */
	lineEndingTags: ReadonlySet<string>;
	/**
	 * What any other tag leaves behind. A space keeps the words on either side
	 * apart; an empty string joins them, which is right for inline markup.
	 */
	tagReplacement: ' ' | '';
}

/** Elements whose content is code or styling, never text to keep. */
type RawTextElement = 'script' | 'style';

const TAG_NAME = /<(\/?)([a-z][a-z0-9]*)/iy;

const NAMED_ENTITIES: Record<string, string> = {
	nbsp: ' ',
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'"
};

const ENTITY = /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,6}));/gi;

/** The character a numeric reference names, or nothing when it names none. */
function fromCodePoint(code: number): string {
	// NUL is refused by PostgreSQL in a text column, and the surrogate range
	// and anything past U+10FFFF are not characters.
	if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '';
	return String.fromCodePoint(code);
}

/**
 * Decode the character references a mail or an exported page carries: the
 * five XML ones, `&nbsp;`, and numeric ones in decimal or hex. Each is decoded
 * once, so `&amp;lt;` stays `&lt;`.
 */
export function decodeHtmlEntities(text: string): string {
	return text.replace(ENTITY, (whole, decimal?: string, hex?: string, name?: string) => {
		if (decimal) return fromCodePoint(Number.parseInt(decimal, 10));
		if (hex) return fromCodePoint(Number.parseInt(hex, 16));
		return NAMED_ENTITIES[name!.toLowerCase()] ?? whole;
	});
}

export function htmlToPlainText(html: string, options: HtmlToTextOptions): string {
	const out: string[] = [];
	const closers: Record<RawTextElement, RegExp> = {
		script: /<\/script/gi,
		style: /<\/style/gi
	};
	// Set once a search for the closing half has failed. It would fail from any
	// later position too, so it is not run again.
	const unclosed: Record<RawTextElement | 'comment', boolean> = {
		script: false,
		style: false,
		comment: false
	};

	let pos = 0;
	while (pos < html.length) {
		const lt = html.indexOf('<', pos);
		if (lt === -1) {
			out.push(html.slice(pos));
			break;
		}
		if (lt > pos) out.push(html.slice(pos, lt));

		if (!unclosed.comment && html.startsWith('<!--', lt)) {
			const end = html.indexOf('-->', lt + 4);
			if (end !== -1) {
				pos = end + 3;
				continue;
			}
			unclosed.comment = true;
		}

		const gt = html.indexOf('>', lt + 1);
		if (gt === -1) {
			// No tag can end after this point: the rest is text.
			out.push(html.slice(lt));
			break;
		}
		if (gt === lt + 1) {
			out.push('<>');
			pos = gt + 1;
			continue;
		}

		TAG_NAME.lastIndex = lt;
		const tag = TAG_NAME.exec(html);
		const closing = tag?.[1] === '/';
		const name = tag?.[2].toLowerCase() ?? '';
		pos = gt + 1;

		if (!closing && (name === 'script' || name === 'style') && !unclosed[name]) {
			const closer = closers[name];
			closer.lastIndex = pos;
			const close = closer.exec(html);
			const closeEnd = close ? html.indexOf('>', close.index) : -1;
			if (closeEnd !== -1) {
				pos = closeEnd + 1;
				continue;
			}
			// Never closed: the tag goes like any other and what follows is text.
			unclosed[name] = true;
		}

		if (name === 'br' || (closing && options.lineEndingTags.has(name))) out.push('\n');
		else out.push(options.tagReplacement);
	}

	return decodeHtmlEntities(out.join(''));
}
