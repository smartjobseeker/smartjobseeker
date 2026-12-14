/**
 * Taking a named person out of job postings, and keeping them out.
 *
 * A posting can name a person: the recruiter who placed it, a contact with a
 * phone number, an address to send a CV to. That person did not sign up for
 * anything here, and can ask for their details to be removed (GDPR Art. 17
 * and 21). Removing them once is not enough: the same posting is read again
 * by the next import and by the nightly feed sweep, and the details would be
 * back the day after.
 *
 * So a request becomes an entry on a short list: the names, addresses and
 * numbers to look for. This module turns the list into something that can be
 * run over text, and says what a posting looks like with those details taken
 * out. It is run in two places with the same result: over what is stored,
 * when an entry is added, and over every posting on its way in, for as long
 * as the entry stands.
 *
 * The list holds the very details the person asked to have removed, because
 * nothing else can recognise them the next time they arrive. That is what a
 * list of this kind is for, and it is the only place they are kept.
 *
 * It errs towards removing. A full name is taken out wherever it stands, so
 * another person of the same name goes too: a posting loses little by that,
 * and the alternative is asking someone who objected to prove which mentions
 * are theirs.
 *
 * What is stored is not plain prose. A captured page is HTML, where a name
 * can be written `Dana&nbsp;Reyes` or `<b>Dana</b> Reyes`. A model's answer
 * and a feed's own record are JSON, where a line break is the two characters
 * `\n` and a name at the start of a line reads as `\nDana`. The patterns
 * below are built for those spellings, and a text that is JSON is read as
 * JSON and cleaned string by string.
 *
 * Pure functions, no database: the worker's import path and the app's admin
 * page both call this, and the tests need nothing else.
 */

/** What one request asks to have removed. At least one field holds something. */
export interface RemovalEntry {
	/** Full names, as they can appear: "Dana Reyes", "D. Reyes". */
	names: string[];
	emails: string[];
	phones: string[];
	/** Anything else that points at them, as it is written: a profile link, a handle. */
	texts: string[];
}

export type RemovalKind = 'name' | 'email' | 'phone' | 'text';

/** What stands in a text where a detail was taken out. */
export const REMOVED_MARK = '[removed]';

/** Digits of a phone number that are the same however it is written. */
const SIGNIFICANT_DIGITS = 9;

/** Shortest "anything else" that can go on the list without matching ordinary words. */
const SHORTEST_TEXT = 6;

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Why a value cannot go on the list, or null when it can.
 *
 * The limits are what keeps "errs towards removing" from turning into
 * "removes half the posting": one short word as a name would match in every
 * second sentence, and four digits as a phone number in every salary.
 */
export function entryProblem(kind: RemovalKind, raw: string): string | null {
	const value = raw.trim();
	if (!value) return 'Empty.';
	if (kind === 'email') {
		return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? null : 'Not an email address.';
	}
	if (kind === 'phone') {
		return value.replace(/\D/g, '').length >= SIGNIFICANT_DIGITS
			? null
			: `A phone number needs at least ${SIGNIFICANT_DIGITS} digits.`;
	}
	if (kind === 'text') {
		return value.replace(/[^\p{L}\p{N}]/gu, '').length >= SHORTEST_TEXT
			? null
			: `Too short: it needs at least ${SHORTEST_TEXT} letters or digits, or it matches too much.`;
	}
	const words = value.split(/\s+/).filter((word) => /\p{L}/u.test(word));
	if (words.length < 2) return 'A name needs a first and a last name: one word matches too much.';
	if (value.replace(/[^\p{L}]/gu, '').length < 5)
		return 'Too short to be told from ordinary words.';
	return null;
}

/** An entry with the values that cannot be matched safely left out. */
export function cleanEntry(entry: Partial<RemovalEntry>): RemovalEntry {
	const keep = (kind: RemovalKind, values: string[] | undefined) => [
		...new Set(
			(values ?? [])
				.map((value) => value.trim().normalize('NFC'))
				.filter((value) => !entryProblem(kind, value))
		)
	];
	return {
		names: keep('name', entry.names),
		emails: keep('email', entry.emails).map((email) => email.toLowerCase()),
		phones: keep('phone', entry.phones),
		texts: keep('text', entry.texts)
	};
}

export function isEmptyEntry(entry: RemovalEntry): boolean {
	return entry.names.length + entry.emails.length + entry.phones.length + entry.texts.length === 0;
}

/** The digits a listed phone number is recognised by. */
export const phoneTail = (phone: string) => phone.replace(/\D/g, '').slice(-SIGNIFICANT_DIGITS);

/**
 * The list, ready to run over text. Build it once for many texts: the
 * patterns are compiled here.
 */
export interface Remover {
	/** Nothing is on the list, so nothing can match. */
	readonly empty: boolean;
	/** The text with every listed detail replaced by the mark, and how many were. */
	redact(text: string): { text: string; removed: number };
	/** Whether the text holds a listed detail. */
	matches(text: string | null | undefined): boolean;
}

// ---------------------------------------------------------------------------
// The patterns. `apply-removals.ts` builds a much cruder expression from the
// same list for the database to narrow a table down with, and relies on two
// things here: a run of plain letters, digits, dots, underscores and plus
// signs in a listed value is matched as written, and nothing between the
// digits of a phone number is a digit.
// Its tests hold the two against each other, spelling by spelling.
// ---------------------------------------------------------------------------

/**
 * What can stand between two words of a name without making it another name:
 * white space, the ways HTML writes a space, a tag, and a line break or tab as
 * JSON text spells it.
 */
const GAP = String.raw`(?:\s|\u200b|&nbsp;|&#160;|&#xa0;|&amp;nbsp;|\\[nrt]|<[^<>]*>)+`;

/** The ways an apostrophe and a hyphen are written, so "O'Connor" is also "O’Connor". */
const APOSTROPHES = "'’‘ʼ`´";
const APOSTROPHE = `(?:[${APOSTROPHES}]|&#39;|&#x27;|&apos;|&rsquo;|&lsquo;|&#8217;)`;
const HYPHENS = '-‐‑‒–';
const HYPHEN = `[${HYPHENS}]`;

/** One word of a listed value, as a pattern that also finds its other spellings. */
function wordPattern(word: string): string {
	let out = '';
	for (const char of word) {
		if (APOSTROPHES.includes(char)) out += APOSTROPHE;
		else if (HYPHENS.includes(char)) out += HYPHEN;
		else if (char === '&') out += '&(?:amp;)?';
		// Some JSON writes a slash as `\/`.
		else if (char === '/') out += String.raw`\\?/`;
		else out += escapeRegExp(char);
	}
	return out;
}

/** A value of several words, in order, with nothing but spacing between them. */
const phrasePattern = (value: string) => value.split(/\s+/).map(wordPattern).join(GAP);

/**
 * Not straight after a letter or a digit, so "Dana Reyes" is not found in
 * "Jordana Reyes". The one exception is a letter that is the end of a JSON
 * escape: in `\nDana Reyes` the `n` is a line break, not the end of a word.
 */
const NOT_AFTER_WORD = String.raw`(?<!(?<!\\)[\p{L}\p{N}])`;
const NOT_BEFORE_WORD = String.raw`(?![\p{L}\p{N}])`;

/** The `@` of an address, as itself, as HTML writes it, and as "(at)" or "[at]". */
const AT = String.raw`(?:@|&#64;|&#x40;|&commat;|\s{0,3}[\[({]\s{0,2}at\s{0,2}[\])}]\s{0,3})`;

/**
 * What can stand between two digits of one phone number. No digit is part of
 * it, which the database's filter for a number relies on.
 */
const DIGIT_GAP = String.raw`(?:[\s().\-/]|&nbsp;|\\[nrt]){0,3}`;

/**
 * What can stand before the digits a number is recognised by: a plus or a
 * double zero, and up to six more digits (a country code, a leading zero, the
 * start of a long number), written close together. Close, so that another
 * number on the same line is not swallowed with it.
 */
const PHONE_HEAD = String.raw`(?:\+|00)?(?:\(?\d\)?(?:[ \u00a0().\-]{0,2}|&nbsp;)){0,6}`;

/** A text that is a JSON object or list, read as one, with the indentation it was written in. */
function parsedJson(text: string): { value: object; indent: string | number } | null {
	if (!/^\s*[[{]/.test(text)) return null;
	try {
		const value: unknown = JSON.parse(text);
		if (value === null || typeof value !== 'object') return null;
		return { value, indent: /^\s*[[{]\r?\n([ \t]+)/.exec(text)?.[1] ?? 0 };
	} catch {
		return null;
	}
}

export function buildRemover(entries: Partial<RemovalEntry>[]): Remover {
	const phrases = new Set<string>();
	const emails = new Set<string>();
	const tails = new Set<string>();
	for (const entry of entries.map(cleanEntry)) {
		entry.names.forEach((name) => phrases.add(name));
		entry.texts.forEach((text) => phrases.add(text));
		entry.emails.forEach((email) => emails.add(email));
		entry.phones.forEach((phone) => tails.add(phoneTail(phone)));
	}

	// A name as a phrase: its words in order, spacing between them, and no
	// letter or digit on either side. Longest first, so a name that contains
	// another goes whole.
	const phrasePatternAll =
		phrases.size > 0
			? new RegExp(
					`${NOT_AFTER_WORD}(?:${[...phrases]
						.sort((a, b) => b.length - a.length)
						.map(phrasePattern)
						.join('|')})${NOT_BEFORE_WORD}`,
					'giu'
				)
			: null;

	// An address, whole: not the tail of a longer local part, not the head of
	// a longer domain.
	const emailPattern =
		emails.size > 0
			? new RegExp(
					String.raw`(?<!(?<!\\)\w|[.+-])(?:${[...emails]
						.map((email) => {
							const at = email.lastIndexOf('@');
							return wordPattern(email.slice(0, at)) + AT + wordPattern(email.slice(at + 1));
						})
						.join('|')})(?![\w-]|\.[a-z])`,
					'giu'
				)
			: null;

	// A number by the digits that stay the same however it is written, with
	// what is written in front of them. Not inside a word or an address.
	const phonePattern =
		tails.size > 0
			? new RegExp(
					String.raw`(?<!(?<!\\)[\p{L}\p{N}_])(?<!@)${PHONE_HEAD}(?:${[...tails]
						.map((tail) => tail.split('').join(DIGIT_GAP))
						.join('|')})(?![\w@])`,
					'giu'
				)
			: null;

	const empty = !phrasePatternAll && !emailPattern && !phonePattern;

	function redactPlain(text: string): { text: string; removed: number } {
		let removed = 0;
		const mark = () => {
			removed++;
			return REMOVED_MARK;
		};
		// One form for an accented letter, the form the list is kept in.
		let out = text.normalize('NFC');
		// Addresses before names: an address often holds the name, and half an
		// address left behind still says whose it was.
		if (emailPattern) out = out.replace(emailPattern, mark);
		if (phrasePatternAll) out = out.replace(phrasePatternAll, mark);
		if (phonePattern) {
			out = out.replace(phonePattern, (found: string) => {
				// "(07700) 900 123" opens with a bracket of its own. In
				// "(07700 900 123)" the bracket is the sentence's, and stays.
				const sentenceBracket = found.startsWith('(') && !found.includes(')');
				return (sentenceBracket ? '(' : '') + mark();
			});
		}
		return removed > 0 ? { text: out, removed } : { text, removed: 0 };
	}

	const remover: Remover = {
		empty,
		redact(text) {
			if (empty || !text) return { text, removed: 0 };
			// JSON kept as text is cleaned string by string, where a line break
			// is a line break again. The plain patterns still read `\n` as one,
			// for JSON that was cut off or sits inside other text.
			const json = parsedJson(text);
			if (!json) return redactPlain(text);
			const result = redactJson(json.value, remover);
			return result.removed > 0
				? { text: JSON.stringify(result.value, null, json.indent), removed: result.removed }
				: { text, removed: 0 };
		},
		matches: (text) => !!text && !empty && remover.redact(text).removed > 0
	};
	return remover;
}

/**
 * Any JSON value with the listed details taken out of every string in it.
 *
 * For the copies of a posting that are kept as structure and not as text: a
 * feed's own record of it, the fields a model read out of it. Only string
 * values are touched, so the structure stays what it was, dates and numbers
 * included. The same object is returned when nothing in it matched.
 */
export function redactJson<T>(value: T, remover: Remover): { value: T; removed: number } {
	if (remover.empty) return { value, removed: 0 };
	let removed = 0;
	const walk = (node: unknown): unknown => {
		if (typeof node === 'string') {
			const result = remover.redact(node);
			removed += result.removed;
			return result.text;
		}
		if (Array.isArray(node)) return node.map(walk);
		// A plain record is walked. Anything else that is an object (a date, a
		// buffer) is not text, and is handed back as it is.
		const kind = node && typeof node === 'object' ? Object.getPrototypeOf(node) : undefined;
		if (kind === Object.prototype || kind === null) {
			return Object.fromEntries(
				Object.entries(node as Record<string, unknown>).map(([key, child]) => [key, walk(child)])
			);
		}
		return node;
	};
	const out = walk(value) as T;
	return removed > 0 ? { value: out, removed } : { value, removed: 0 };
}

/** The parts of a posting a person can be named in. */
export interface PostingText {
	title?: string | null;
	company?: string | null;
	job_poster?: string | null;
	job_description?: string | null;
	description_compact?: string | null;
	source_html_stripped?: string | null;
	company_description?: string | null;
	office_location?: string | null;
}

const TEXT_FIELDS = [
	'title',
	'company',
	'job_description',
	'description_compact',
	'source_html_stripped',
	'company_description',
	'office_location'
] as const;

/** What `withoutListedPeople` changed: the poster is emptied, a text is rewritten. */
export type PostingChanges = { job_poster?: null } & Partial<
	Record<(typeof TEXT_FIELDS)[number], string>
>;

/**
 * A posting with the listed details taken out, or null when it holds none.
 *
 * Only the fields that changed are returned, so the caller writes exactly
 * those. The poster field is a person or an agency in a few words: when the
 * person is on the list the field is emptied, since what would be left of it
 * ("[removed] (Lead Recruiter)") still points at them. The same goes for a
 * poster that already carries the mark: a page that was cleaned before a
 * model read it comes back with the mark where the name stood, and that is
 * not a poster either.
 */
export function withoutListedPeople(
	posting: PostingText,
	remover: Remover
): { changes: PostingChanges; removed: number } | null {
	const changes: PostingChanges = {};
	let removed = 0;

	if (
		posting.job_poster &&
		(posting.job_poster.includes(REMOVED_MARK) || remover.matches(posting.job_poster))
	) {
		changes.job_poster = null;
		removed++;
	}
	if (!remover.empty) {
		for (const field of TEXT_FIELDS) {
			const value = posting[field];
			if (!value) continue;
			const result = remover.redact(value);
			if (result.removed > 0) {
				changes[field] = result.text;
				removed += result.removed;
			}
		}
	}
	return removed > 0 ? { changes, removed } : null;
}

/**
 * Everything an import read out of a posting, with the listed details taken
 * out of every text in it, whatever the field: a name can stand in a location
 * or in a list of responsibilities as well as in the description. This is
 * for what an import is about to match and store, where `withoutListedPeople`
 * is for a row that is stored already, column by column.
 *
 * The poster is emptied when it named a listed person, or carries the mark
 * left for one, for the reason given there.
 */
export function importWithoutListedPeople<T extends { job_poster?: string | null }>(
	fields: T,
	remover: Remover
): { value: T; removed: number } {
	const cleaned = redactJson(fields, remover);
	if (!cleaned.value.job_poster?.includes(REMOVED_MARK)) return cleaned;
	return { value: { ...cleaned.value, job_poster: null }, removed: Math.max(cleaned.removed, 1) };
}
