/**
 * Record types for the per-application "Activity" stream.
 *
 * A record is any written account of what happened on an application —
 * correspondence, interview rounds, recruiter feedback, an assessment brief, an
 * offer, background research — optionally carrying the file it came from.
 * Keeping those as typed rows (rather than loose notes) is what lets the AI
 * features read prior rounds back as context.
 *
 * ## Why the vocabulary is closed, and small
 *
 * A type earns a slot only if a consumer that CANNOT read the content needs it.
 * The model reads every record on every turn, so any distinction it can
 * re-derive at read time is free and does not need storing. The blind consumers
 * are the only ones that count: TRIM_ORDER (which drops entries before the
 * model sees anything), the pill/filters (a user scanning without opening), and
 * the cross-application comparison spine (aggregate counts).
 *
 * That test is why there is no `email` vs `im` split — once the platform is
 * agreed to be irrelevant, what is left is a register difference the content
 * carries on its face — and no `document` type, which would mean "this one has
 * a file attached", i.e. categorising by input method, which is exactly what
 * the Activity unification exists to remove.
 *
 * See planning/APPLICATION-ACTIVITY.md.
 */

export const recordTypes = [
	{
		value: 'message',
		label: 'Message',
		hint: 'An email, a LinkedIn message, any thread worth keeping'
	},
	{
		value: 'interview_recap',
		label: 'Interview recap',
		hint: "How a round went, while it's fresh"
	},
	{
		value: 'feedback',
		label: 'Feedback',
		hint: 'What the interviewer or recruiter told you'
	},
	{
		value: 'assessment',
		label: 'Assessment / assignment',
		hint: 'The brief, and how you approached it'
	},
	{
		value: 'transcript',
		label: 'Transcript',
		hint: 'Verbatim notes or a recording transcript'
	},
	{
		value: 'offer',
		label: 'Offer',
		hint: 'What they offered, and the terms'
	},
	{
		value: 'contract',
		label: 'Contract',
		hint: 'The agreement itself'
	},
	{
		value: 'research',
		label: 'Research',
		hint: 'What you dug up about the company or the team'
	},
	{
		// NOT "other". This is the authorship kind — the applicant's own writing —
		// and it is the one distinction here invisible to a content reader, because
		// it only shows up in aggregate: several entries all written by you and
		// nothing received means no employer contact yet on this application.
		//
		// It doubles as the fallback when derivation cannot classify something,
		// which is safe ONLY because that aggregate keys on `contacts` being empty
		// rather than on this type. Anything reading it off the type instead will
		// be subtly wrong.
		value: 'note',
		label: 'Note / update',
		hint: 'Something you jotted down yourself'
	}
] as const;

export type RecordType = (typeof recordTypes)[number]['value'];

export const recordTypeValues: string[] = recordTypes.map((t) => t.value);

export function getRecordTypeLabel(type: string | null): string {
	return recordTypes.find((t) => t.value === type)?.label || 'Note / update';
}

/** The day it is now on a clock this many hours ahead of UTC. */
function dayAt(hours: number): string {
	return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Today, as the `event_date` column wants it.
 *
 * Shared rather than redefined per writer: an entry created by the composer and
 * one created from the chat land in the same column and the same chronology,
 * and two definitions of "today" is how one of them ends up a day off in a
 * timezone nobody tested.
 */
export function today(): string {
	return dayAt(0);
}

/**
 * The last day it is already today somewhere: UTC+14. A day somebody picks is held
 * against this one, since just after midnight theirs is ahead of `today()`.
 */
export function latestToday(): string {
	return dayAt(14);
}

/**
 * Today for whoever saves a form, as their browser sent it (`localToday()`), for a day
 * the save fills in by itself. `today()` when what it sent is today nowhere: a clock
 * that is off, or a tab that sent nothing.
 */
export function postedToday(posted: unknown): string {
	return [-12, 0, 14].map(dayAt).find((day) => day === posted) ?? today();
}

/** Today on the clock of whoever is looking, for a date field in the browser. */
export function localToday(): string {
	const now = new Date();
	return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/**
 * How many entries with content an application needs before its standing
 * summary is worth writing. Below this the entries ARE the summary.
 *
 * Shared rather than duplicated because the summariser and the overview card
 * read it for opposite reasons, and they have to agree: the server skips
 * generation below it, and the card uses it to tell "nothing to condense" apart
 * from "nobody has looked yet". Drifting versions would make the card
 * cheerfully report a gap that is really the rule working.
 */
export const MIN_ENTRIES_FOR_SUMMARY = 2;

/**
 * An entry longer than this holds more than anyone takes in at a glance: the
 * summariser reads it through its digest rather than whole, and it is worth a
 * summary even when it is the only entry.
 *
 * Measured on dev in 2026-09: the median entry is ~5,000 characters, and 71 of
 * 92 were over this.
 */
export const LONG_ENTRY_CHARS = 1500;

/**
 * Whether an application's entries are worth a summary and key facts, from the
 * length of each entry's text.
 *
 * Two entries, or one long one. It used to be two entries flat, and that
 * skipped exactly the applications that most needed reading: a first call kept
 * as one long transcript is the whole of what is known about a role, and its
 * overview showed nothing at all until something else was logged. A single
 * SHORT entry still says everything a summary would.
 */
export function summaryIsWorthWriting(contentLengths: number[]): boolean {
	const usable = contentLengths.filter((n) => n > 0);
	return (
		usable.length >= MIN_ENTRIES_FOR_SUMMARY ||
		(usable.length === 1 && usable[0] > LONG_ENTRY_CHARS)
	);
}

/**
 * Who a record involves, stored on `application_records.contacts` as
 * `[{ name, role }]`.
 *
 * jsonb rather than a table because the derivation pass fills it for free and
 * the expensive part of a contacts table is the CRUD UI to manage people;
 * "everyone on this application" is a read-time roll-up over a handful of rows.
 * Promote to `application_contacts` (the name `contacts` is taken — it is
 * user↔user connections for device sharing) as soon as something needs to
 * attach to the *person*: notes, a profile URL, history across applications.
 */
export const contactRoles = [
	{ value: 'recruiter', label: 'Recruiter' },
	{ value: 'hiring_manager', label: 'Hiring manager' },
	{ value: 'technical_interviewer', label: 'Technical interviewer' },
	{ value: 'hr', label: 'HR' },
	{ value: 'agency', label: 'Agency' },
	{ value: 'referral', label: 'Referral' },
	{ value: 'other', label: 'Other' }
] as const;

export type ContactRole = (typeof contactRoles)[number]['value'];

export const contactRoleValues: string[] = contactRoles.map((r) => r.value);

/** A person involved in a record. Shape of one `contacts` jsonb entry. */
export interface RecordContact {
	name: string;
	role: ContactRole | null;
}

export function getContactRoleLabel(role: string | null): string {
	return contactRoles.find((r) => r.value === role)?.label || '';
}

/** Titles longer than this stop being scannable in a stream. */
const TITLE_MAX = 120;

/**
 * Cut a title to the length the stream can show.
 *
 * Also the guard on the `title` column, which is varchar(255) and NOT NULL: a
 * writer that hands it a longer string gets a database error rather than a
 * truncation, so every writer has to clamp and this is the one that does it.
 */
export function clampRecordTitle(title: string): string {
	const cleaned = title.trim();
	return cleaned.length > TITLE_MAX ? cleaned.slice(0, TITLE_MAX).trimEnd() + '…' : cleaned;
}

/**
 * A usable title from an entry's content.
 *
 * The non-LLM fallback: the derivation pass will do better, and until it lands
 * the composer must still never ask for a title. A first line is right
 * surprisingly often — pasted emails lead with a subject, notes lead with their
 * point — which is what makes "no title field" viable before any AI is wired up.
 *
 * Lives here rather than in the route because SvelteKit only permits its own
 * named exports from `+page.server.ts`, and because pure derivation deserves a
 * unit test that does not need a request.
 */
export function deriveRecordTitle(content: string): string {
	const firstLine =
		content
			.split('\n')
			.map((l) => l.trim())
			.find(Boolean) ?? '';
	// Strip a leading "Subject:" so a pasted email doesn't title itself with it.
	const cleaned = firstLine.replace(/^(subject|onderwerp)\s*:\s*/i, '').trim();
	if (!cleaned) return 'Untitled';
	return clampRecordTitle(cleaned);
}
