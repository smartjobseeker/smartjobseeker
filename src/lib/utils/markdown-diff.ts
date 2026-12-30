/**
 * A word diff of two markdown texts, shown formatted rather than as source.
 *
 * The version timeline used to print the diff in a `<pre>`, so a text that
 * reads as paragraphs, bold and bullets everywhere else on the page turned
 * into `**`, `-` and `#` the moment you asked what changed. This renders the
 * same word diff (`computeDiff`) as the new text's formatting, with the words
 * it added and removed marked inside it.
 *
 * ## How the marks survive the markdown renderer
 *
 * `renderSafeMarkdown` escapes raw HTML on purpose (it is the XSS guard for
 * model output), so `<ins>` written into the source would come out as text.
 * Instead each changed word is fenced with private-use characters, which
 * markdown treats as ordinary letters, and the rendered HTML is walked text
 * run by text run, turning the fences into spans. Never across a tag: a change
 * that starts inside `**bold**` and ends after it becomes two spans, one inside
 * the `<strong>` and one outside, so the HTML stays well nested.
 *
 * The fences go round each word, not round a run, for the same reason: a run
 * can span a paragraph break or a list item, and a fence must never sit where
 * it would stop markdown seeing a block. That is also why a list marker or
 * heading hash the new text added at the start of a line is left bare: the new
 * structure renders as structure. One it removed is fenced, so it shows as a
 * struck `-` rather than quietly turning the line back into a list.
 *
 * A removed word is shown as plain struck text, its own markup taken out. The
 * new text's words joined are exactly the new text, so their markup pairs up;
 * a removed word set in among them would carry half of something into it. Two
 * words sharing one link, `[my site](a)` rewritten as `[my site](b)`, diff to a
 * removed `site](a)` beside an added `site](b)`, and the renderer closed the
 * link on the removed half and printed the new address as text. `**five` beside
 * `**six` paired the wrong way round the same way.
 *
 * What a formatted view cannot show is a change with no words in it: a
 * paragraph split, or a line break moved. `marked` says whether anything was
 * marked at all, so the caller can say so.
 */
import { computeDiff } from './word-diff';
import { escapeHtml, renderSafeMarkdown } from './safe-markdown';

const ADD_OPEN = '\uE000';
const ADD_CLOSE = '\uE001';
const DEL_OPEN = '\uE002';
const DEL_CLOSE = '\uE003';
const FENCES = /[\uE000-\uE003]/g;

/** The marks, shared with the plain word diffs (`DiffSegments`) so both read alike. */
export const DIFF_ADDED_CLASS = 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300';
export const DIFF_REMOVED_CLASS = 'bg-red-500/20 text-red-700 dark:text-red-300';

/**
 * A token that makes a block when it opens a line: a list marker, a heading,
 * a quote, a rule or a code fence.
 */
const BLOCK_MARKER = /^(?:#{1,6}|[-*+]|\d{1,9}[.)]|>+|([-*_])\1{2,}|`{3,}.*|~{3,}.*)$/;

export interface MarkdownDiff {
	/** Safe to `{@html}`: `renderSafeMarkdown`'s output with spans added. */
	html: string;
	/** Whether any word was marked. False for a change in spacing alone. */
	marked: boolean;
}

export function markdownDiff(oldText: string, newText: string): MarkdownDiff {
	const segments = computeDiff(oldText.replace(FENCES, ''), newText.replace(FENCES, ''));

	let source = '';
	for (const seg of segments) {
		if (seg.type === 'same') {
			source += seg.text;
			continue;
		}
		const [open, close] = seg.type === 'added' ? [ADD_OPEN, ADD_CLOSE] : [DEL_OPEN, DEL_CLOSE];
		source += seg.text.replace(/\S+/g, (word, offset: number, run: string) => {
			if (seg.type === 'removed') {
				const text = inert(word);
				return text ? open + text + close : '';
			}
			if (BLOCK_MARKER.test(word) && opensLine(source + run.slice(0, offset))) return word;
			return fence(word, open, close);
		});
	}

	// Two marked words with only a space between them are one run, so a changed
	// sentence reads as one highlight rather than a row of them. Not across a
	// line break, which is where markdown decides its blocks.
	source = source.replace(/\uE001([ \t]+)\uE000/g, '$1').replace(/\uE003([ \t]+)\uE002/g, '$1');

	// `breaks` as in the version's own text (VersionBox), where a line break shows.
	return markRuns(renderSafeMarkdown(source, { breaks: true }));
}

/**
 * A word between fences, its emphasis markers outside them.
 *
 * Whether `**` opens or closes depends on the character beside it, and a fence
 * is not whitespace or punctuation. `bold.**` fenced whole puts the fence after
 * the closer with a full stop before it, which by CommonMark's rule cannot
 * close, and the sentence printed its asterisks. Outside the fence, each marker
 * sits beside the same character it has in the text.
 */
function fence(word: string, open: string, close: string): string {
	const [, lead, body, trail] = /^([*_~]*)(.*?)([*_~]*)$/s.exec(word)!;
	return body ? lead + open + body + close + trail : word;
}

/**
 * A removed word as text: a link's brackets and address, and emphasis at
 * either end, taken out; whatever markup is left escaped, so it prints.
 */
function inert(word: string): string {
	return word
		.replace(/!?\[|\]\([^)]*\)|\]/g, '')
		.replace(/^[*_~`]+|[*_~`]+(?=\W*$)/g, '')
		.replace(/[\\`*_[\]~|]/g, '\\$&');
}

/** Whether what follows `before` starts a line: only indentation since the last break. */
function opensLine(before: string): boolean {
	return /(?:^|\n)[ \t]*$/.test(before);
}

/**
 * Turn the fences in rendered HTML into spans, one text run at a time.
 *
 * Splitting on tags is sound here because the HTML is `marked`'s: every `<`
 * and `>` in text and attributes arrives escaped, so the only ones left are
 * tags. A fence inside a tag (a link's address, an image's alt text) is
 * dropped there.
 */
function markRuns(html: string): MarkdownDiff {
	let state: 'same' | 'added' | 'removed' = 'same';
	let marked = false;
	let out = '';

	for (const part of html.split(/(<[^>]*>)/)) {
		if (part.startsWith('<')) {
			out += part.replace(FENCES, '');
			continue;
		}
		let run = '';
		const flush = () => {
			if (!run) return;
			if (state === 'same') out += run;
			else {
				if (/\S/.test(run)) marked = true;
				const cls = state === 'added' ? DIFF_ADDED_CLASS : `${DIFF_REMOVED_CLASS} line-through`;
				out += `<span class="${escapeHtml(cls)}">${run}</span>`;
			}
			run = '';
		};
		for (const ch of part) {
			if (ch === ADD_OPEN || ch === DEL_OPEN || ch === ADD_CLOSE || ch === DEL_CLOSE) {
				flush();
				state = ch === ADD_OPEN ? 'added' : ch === DEL_OPEN ? 'removed' : 'same';
			} else run += ch;
		}
		flush();
	}
	return { html: out, marked };
}
