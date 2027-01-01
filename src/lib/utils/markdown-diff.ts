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
 * ## Tables
 *
 * A table's pipes and dashes are structure too. Fenced, they printed as text, and
 * a removed pipe moved the cells after it a column. They also differed without an
 * edit, because the editor lines the pipes up when it saves. So both texts are
 * compared with their tables spelled one way (`spellTables`), and the pipes and
 * dashes of the new text are the only ones that count. Removed words show in the
 * cell they are beside, and rows that were removed whole as rows.
 *
 * What a formatted view cannot show is a change with no words in it: a
 * paragraph split, or a line break moved. `marked` says whether anything was
 * marked at all, so the caller can say so.
 */
import { lexer, type Tokens } from 'marked';
import { computeDiff } from './word-diff';
import { escapeHtml, renderSafeMarkdown } from './safe-markdown';

const ADD_OPEN = '\uE000';
const ADD_CLOSE = '\uE001';
const DEL_OPEN = '\uE002';
const DEL_CLOSE = '\uE003';
const FENCES = /[\uE000-\uE003]/g;

/** A table's signs while it is compared: a row's first pipe, one between cells, the dashes. */
const ROW = '\uE004';
const CELL = '\uE005';
const DASHES = '\uE006';
/** All of the above, which neither text may bring itself. */
const OURS = /[\uE000-\uE006]/g;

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
	const segments = computeDiff(
		spellTables(oldText.replace(OURS, '')),
		spellTables(newText.replace(OURS, ''))
	);

	let source = '';
	segments.forEach(({ type, text }, i) => {
		if (type === 'same') source += text;
		else if (type === 'removed') source = withRemoved(source, text, segments[i + 1]?.text);
		else {
			source += text.replace(/\S+/g, (word, offset: number, run: string) => {
				if (isTableSign(word)) return word;
				if (BLOCK_MARKER.test(word) && opensLine(source + run.slice(0, offset))) return word;
				return fence(word, ADD_OPEN, ADD_CLOSE);
			});
		}
	});

	// Two marked words with only a space between them are one run, so a changed
	// sentence reads as one highlight rather than a row of them. Not across a
	// line break, which is where markdown decides its blocks.
	source = source.replace(/\uE001([ \t]+)\uE000/g, '$1').replace(/\uE003([ \t]+)\uE002/g, '$1');

	// A row's closing pipe comes last, behind the words struck from its last cell.
	source = source
		.replace(/\uE004.*/g, '$& |')
		.replace(/[\uE004\uE005]/g, '|')
		.replaceAll(DASHES, '');

	// `breaks` as in the version's own text (VersionBox), where a line break shows.
	return markRuns(renderSafeMarkdown(source, { breaks: true }));
}

const isTableSign = (word: string): boolean =>
	word === ROW || word === CELL || word.startsWith(DASHES);

const STARTS_ROW = /^\s*\uE004/;
const STARTS_DASHES = /^\s*\uE006/;
/** A text whose first row is a header, and one with the dashes of a header that is not in it. */
const HEADED = /^[^\uE004]*\uE004.*\n\s*\uE006/;
const HEADLESS = /^[^\uE004]*\uE006/;
/** Nothing but rows, of one table. */
const ONLY_ROWS = /^\s*(?:\uE004.*(?:\n[ \t]*|$))+\s*$/;
/** A text whose last line is a table's, and one where that is the line of dashes. */
const IN_TABLE = /[\uE004\uE006].*$/;
const ON_DASHES = /\uE006.*$/;
/** A blank line or nothing more: where a table ends. */
const ENDS_BLOCK = /^[ \t]*(?:$|\n[ \t]*(?:\n|$))/;

/**
 * The text so far with a removed run behind it, put where it breaks no table.
 * `next` is the text that comes after the run.
 */
function withRemoved(source: string, run: string, next = ''): string {
	const base = source.trimEnd();
	const gap = source.slice(base.length);
	const inTable = IN_TABLE.test(base);
	const tableGoesOn = inTable && !ENDS_BLOCK.test(gap + next);

	// Rows stay rows when they are whole, and under their own header or in a table.
	const wholeLines = !next || STARTS_ROW.test(next) || /\n\s*$/.test(run);
	const rows =
		wholeLines &&
		run.includes(ROW) &&
		(tableGoesOn
			? ONLY_ROWS.test(run) && !STARTS_DASHES.test(next)
			: inTable
				? !HEADLESS.test(run)
				: HEADED.test(run));
	const words = run.replace(/\S+/g, (word) => {
		if (isTableSign(word)) return rows ? word : '';
		const text = inert(word);
		return text ? DEL_OPEN + text + DEL_CLOSE : '';
	});
	const struck = words.trim();
	if (!struck) return source;

	if (rows && STARTS_ROW.test(run)) {
		// A table of its own, or more rows of the one above.
		return HEADED.test(run) ? `${base}\n\n${struck}\n\n` : `${base}\n${struck}${gap}`;
	}
	if (tableGoesOn || (ON_DASHES.test(base) && !gap)) {
		// In the cell before it, or under the dashes as a row.
		const cell = struck.replace(/\s+/g, ' ');
		return `${base}${ON_DASHES.test(base) ? `\n${ROW}` : ''} ${cell}${gap}`;
	}
	// In front of a row's first pipe it would be one more cell, and words right under
	// a row are one more row.
	if (rows || STARTS_ROW.test(next)) return `${source}${words.trimEnd()}\n\n`;
	return source + words;
}

/**
 * The text with its tables spelled one way, however their pipes were lined up, and
 * the signs that hold them together as words of their own.
 */
function spellTables(text: string): string {
	return lexer(text)
		.map((token) => (token.type === 'table' ? spelled(token as Tokens.Table) : token.raw))
		.join('');
}

function spelled({ header, align, rows, raw }: Tokens.Table): string {
	const row = (cells: Tokens.TableCell[]) =>
		`${ROW} ${cells.map((cell) => cell.text.replaceAll('|', '\\|')).join(` ${CELL} `)}`;
	const dashes = align.map(
		(side) =>
			`${side === 'left' || side === 'center' ? ':' : ''}---${side === 'right' || side === 'center' ? ':' : ''}`
	);
	return (
		[row(header), `${DASHES}|${dashes.join('|')}|`, ...rows.map(row)].join('\n') +
		/\n*$/.exec(raw)![0]
	);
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
