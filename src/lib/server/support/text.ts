/**
 * Reading a support mail as text: its HTML flattened, the quoted history of a
 * reply cut off, and auto-replies told apart from people.
 *
 * Anyone can write to the support address, so everything here works a line at
 * a time on a capped input. The pattern chains that once read these bodies
 * took seconds on a few hundred KB of the wrong character
 * (`email/__tests__` keeps those inputs).
 */

import { htmlToPlainText } from '../html/to-text';

/** Longest body kept, in characters. A support message past this is not a message. */
export const MAX_BODY_CHARS = 50_000;

/** Above the answer in every mail we send; a reply is cut where it reappears. */
export const REPLY_MARKER = '##- Please type your reply above this line -##';
const MARKER_TEXT = 'Please type your reply above this line';

const LINE_ENDING_TAGS: ReadonlySet<string> = new Set([
	'p',
	'div',
	'tr',
	'li',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6'
]);

/** Text of an HTML-only message, keeping its line breaks. */
export function htmlToText(html: string): string {
	return htmlToPlainText(html, { lineEndingTags: LINE_ENDING_TAGS, tagReplacement: '' })
		.replace(/[ \t]+/g, ' ')
		.replace(/ ?\n ?/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/** The text of a message: its plain part, or its HTML read as text. Capped. */
export function bodyOf(mail: { bodyText: string | null; bodyHtml: string | null }): string {
	const text =
		mail.bodyText?.trim() ||
		(mail.bodyHtml ? htmlToText(mail.bodyHtml.slice(0, MAX_BODY_CHARS * 4)) : '');
	return text.replace(/\r\n?/g, '\n').slice(0, MAX_BODY_CHARS).trim();
}

/** The line a mail client puts above what it quotes: "On … wrote:", "Op … schreef:". */
const ATTRIBUTION_END =
	/(wrote|schreef|schrieb|a écrit|escribió|ha scritto|skrev|napisał)\s*:\s*$/i;
const ATTRIBUTION_START = /^\s*(on|op|am|le|el|il|den|w)\s/i;
/** Dutch and German put the name after the verb: "Op … schreef Support <…>:". */
const ATTRIBUTION_VERB_FIRST = /^\s*(op|am)\s[^\n]{0,300}\b(schreef|schrieb)\b[^\n]{0,300}:\s*$/i;
const ORIGINAL_MESSAGE = /^\s*-{2,}\s*(original message|forwarded message|oorspronkelijk bericht)/i;
/** Outlook's quoted header block: "From: …" with "Sent:" or "Date:" below it. */
const OUTLOOK_FROM = /^\s*\*?(from|van|von)\s*:\*?\s/i;
const OUTLOOK_SENT = /^\s*\*?(sent|date|verzonden|datum|gesendet)\s*:\*?\s/i;

/**
 * What a reply adds, without the history it quotes. Cut at our own marker
 * when it survived, else at the attribution line a mail client writes above a
 * quote; a run of ">" lines at the end goes too. When cutting would leave
 * nothing, the whole text is kept: losing a message is worse than a long one.
 */
export function stripQuotedReply(text: string): string {
	const lines = text.split('\n');
	let end = lines.length;

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i].slice(0, 1000);
		if (line.includes(MARKER_TEXT)) {
			end = i;
			break;
		}
		if (ORIGINAL_MESSAGE.test(line)) {
			end = i;
			break;
		}
		if (OUTLOOK_FROM.test(line) && i + 1 < lines.length && OUTLOOK_SENT.test(lines[i + 1])) {
			end = i;
			break;
		}
		if (ATTRIBUTION_VERB_FIRST.test(line)) {
			end = i;
			break;
		}
		if (ATTRIBUTION_END.test(line)) {
			// Gmail wraps a long attribution: "On Mon, … Support <" / "support@…> wrote:".
			const wrapped =
				!ATTRIBUTION_START.test(line) && i > 0 && ATTRIBUTION_START.test(lines[i - 1]);
			end = wrapped ? i - 1 : i;
			break;
		}
	}

	// A bottom-quoted reply has no attribution: drop the trailing ">" block.
	while (end > 0 && (lines[end - 1].trim() === '' || lines[end - 1].trimStart().startsWith('>'))) {
		end--;
	}

	const kept = lines.slice(0, end).join('\n').trim();
	return kept || text.trim();
}

const AUTOMATED_LOCAL_PARTS = new Set([
	'mailer-daemon',
	'postmaster',
	'noreply',
	'no-reply',
	'no_reply',
	'donotreply',
	'do-not-reply',
	'bounce',
	'bounces'
]);

const AUTO_SUBJECT =
	/^(auto(matic|matische?)?[ -]?(reply|response|antwort|antwoord)|automatisch antwoord|out of (the )?office|abwesenheit|afwezig|r[ée]ponse automatique|respuesta autom[aá]tica|undeliverable|undelivered mail|delivery status notification|mail delivery (failed|subsystem)|returned mail|failure notice)\b/i;

/**
 * An out-of-office note, a bounce or another machine's answer. These are kept
 * out of tickets: one would reopen a ticket every time the writer is away.
 */
export function isAutomated(mail: {
	fromAddress: string;
	subject: string | null;
	headers?: Record<string, string>;
}): boolean {
	const h = mail.headers ?? {};
	const autoSubmitted = h['auto-submitted']?.trim().toLowerCase();
	if (autoSubmitted && autoSubmitted !== 'no') return true;
	if (h['x-autoreply'] || h['x-autorespond'] || h['x-autoresponder']) return true;
	const precedence = h['precedence']?.trim().toLowerCase();
	if (precedence && ['bulk', 'junk', 'auto_reply', 'list'].includes(precedence)) return true;
	if (h['list-id'] || h['list-unsubscribe']) return true;

	const local = mail.fromAddress.toLowerCase().split('@')[0]?.replace(/^.*</, '').trim() ?? '';
	if (AUTOMATED_LOCAL_PARTS.has(local)) return true;

	const subject = (mail.subject ?? '')
		.slice(0, 300)
		.replace(/^\s*((re|aw|fw|fwd|antw)\s*:\s*)*/i, '');
	return AUTO_SUBJECT.test(subject);
}
