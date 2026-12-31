/**
 * Setting the marks on the versions of a letter or an answer: final and sent.
 * What they mean is in `$lib/texts/text-marks.ts`.
 */
import { and, asc, eq, gte, inArray, isNull, ne, or } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { application_letters, application_questions } from '#lib/server/db/schema.ts';
import {
	ensureBaselineVersion,
	hasText,
	LETTER_VERSIONS,
	QUESTION_VERSIONS,
	readVersion,
	reopenFinal,
	restoreFinal,
	scoreVersionUse,
	syncLiveText,
	type VersionBinding
} from '#lib/server/ai-chat/entity-versions.ts';
import { today } from '#lib/application-records.ts';
import { letterLabel } from '#lib/texts/letter-label.ts';
import { liveVersion, type TrailVersion, type VersionMark } from '#lib/texts/text-marks.ts';
import { sameText } from '#lib/utils/same-text.ts';

/** The versions of a text that hold one, with their marks, oldest first. */
export async function markedVersions(
	vt: VersionBinding,
	entityId: number
): Promise<(TrailVersion & { content: string })[]> {
	return await db
		.select({
			id: vt.id,
			content: vt.table.content,
			final: vt.table.final,
			sent_on: vt.table.sent_on,
			waiting: vt.table.waiting,
			source: vt.table.source,
			undecided: vt.table.undecided
		})
		.from(vt.table)
		.where(and(eq(vt.fk, entityId), hasText(vt)))
		.orderBy(asc(vt.id));
}

/** Make this version the final one, or none with null. The text follows. */
export async function setFinalVersion(
	vt: VersionBinding,
	entityId: number,
	versionId: number | null
): Promise<void> {
	// Together, since a text has one final version at a time and the index says so.
	await db.transaction(async (tx) => {
		await tx
			.update(vt.table)
			.set({ final: false, was_final: false })
			.where(and(eq(vt.fk, entityId), or(eq(vt.table.final, true), eq(vt.table.was_final, true))));
		if (versionId !== null) {
			await tx
				.update(vt.table)
				.set({ final: true })
				.where(and(eq(vt.fk, entityId), eq(vt.id, versionId), hasText(vt)));
		}
	});
	await syncLiveText(vt, entityId);
}

/**
 * The applicant chose this version, so it is no longer an AI's word for theirs. An
 * AI's version after it was there to choose too and was not, so the next change
 * starts from this one (`workingVersion`). It stays on offer in the timeline, but
 * not beside a final version (`waitingVersions`).
 */
async function decide(vt: VersionBinding, entityId: number, versionId: number): Promise<void> {
	await db
		.update(vt.table)
		.set({ undecided: false })
		.where(and(eq(vt.fk, entityId), gte(vt.id, versionId)));
}

/**
 * Take `decide` back for these versions, for an undo. One that is final or was
 * sent has been decided on since.
 */
export async function leaveUndecided(
	vt: VersionBinding,
	entityId: number,
	versionIds: number[]
): Promise<void> {
	if (versionIds.length === 0) return;
	await db
		.update(vt.table)
		.set({ undecided: true })
		.where(
			and(
				eq(vt.fk, entityId),
				inArray(vt.id, versionIds),
				eq(vt.table.final, false),
				isNull(vt.table.sent_on)
			)
		);
}

/**
 * Set one mark on one version of a text. `versionId` null is whichever version
 * is the text now; a row without any gets its text as the first one. False
 * when there is no such version with a text. `sentOn` is the day for "sent",
 * today when it is not given.
 */
export async function markVersion(
	vt: VersionBinding,
	entityId: number,
	versionId: number | null,
	mark: VersionMark,
	committed: string | null,
	sentOn: string = today()
): Promise<boolean> {
	if (versionId === null) {
		await ensureBaselineVersion(vt, entityId, committed);
		versionId = liveVersion(await markedVersions(vt, entityId))?.id ?? null;
	}
	const version = versionId === null ? null : await readVersion(vt, entityId, versionId);
	if (!version?.content) return false;

	if (mark === 'final' || mark === 'sent' || mark === 'accepted') {
		await decide(vt, entityId, version.id);
	}
	if (mark === 'final') await setFinalVersion(vt, entityId, version.id);
	else {
		await db
			.update(vt.table)
			.set(
				mark === 'draft'
					? { final: false, was_final: false }
					: mark === 'accepted'
						? { waiting: false }
						: mark === 'sent'
							? { sent_on: sentOn }
							: // Their word on it, also where it was never marked: "Did it go out
								// like this?" is not asked again.
								{ sent_on: null, undecided: false }
			)
			.where(and(eq(vt.fk, entityId), eq(vt.id, version.id)));
		if (mark === 'accepted') await reopenFinal(vt, entityId, version.id);
		await syncLiveText(vt, entityId);
	}
	if (mark === 'final' || mark === 'sent') scoreVersionUse(vt, entityId, version.content);

	// "Not sent" on an email also lets go of the Activity entry its sending was
	// logged as, or the page would still call it sent. The entry itself stays.
	if (mark === 'unsent' && vt === LETTER_VERSIONS) {
		await db
			.update(application_letters)
			.set({ sent_record_id: null })
			.where(eq(application_letters.id, entityId));
	}
	return true;
}

/**
 * Take back that a version became the text on an approval: it waits again, and the
 * text says what it did, final again if it was. Refused when that is no longer what
 * it says, since then there is nothing of the approval left to take back.
 */
export async function unuseVersion(
	vt: VersionBinding,
	entityId: number,
	versionId: number,
	noun: string
): Promise<void> {
	const live = liveVersion(await markedVersions(vt, entityId));
	if (live?.id !== versionId) {
		throw new Error(`Your ${noun} no longer says this version, so there is nothing to undo.`);
	}
	if (live.final || live.sent_on) {
		throw new Error(
			`You marked this version ${live.sent_on ? 'sent' : 'final'} since. Take that back on ` +
				`its page first.`
		);
	}
	await db
		.update(vt.table)
		.set({ waiting: true, undecided: true })
		.where(and(eq(vt.fk, entityId), eq(vt.id, versionId)));
	await restoreFinal(vt, entityId);
	await syncLiveText(vt, entityId, { emptied: true });
}

/** The cover letters and answers of an application that hold a text. */
async function textsThatGoOut(
	applicationId: number
): Promise<{ vt: VersionBinding; id: number; text: string | null; label: string }[]> {
	const letters = await db
		.select({
			id: application_letters.id,
			text: application_letters.content,
			title: application_letters.title,
			letter_type: application_letters.letter_type
		})
		.from(application_letters)
		.where(
			and(
				eq(application_letters.application_id, applicationId),
				eq(application_letters.letter_type, 'cover_letter'),
				ne(application_letters.content, '')
			)
		);
	const answers = await db
		.select({
			id: application_questions.id,
			text: application_questions.answer,
			question: application_questions.question
		})
		.from(application_questions)
		.where(
			and(
				eq(application_questions.application_id, applicationId),
				ne(application_questions.answer, '')
			)
		);
	return [
		...letters.map(({ id, text, ...letter }) => ({
			vt: LETTER_VERSIONS,
			id,
			text,
			label: letterLabel(letter.letter_type, letter.title)
		})),
		...answers.map(({ id, text, question }) => ({
			vt: QUESTION_VERSIONS,
			id,
			text,
			label: `the answer to "${shortened(question)}"`
		}))
	];
}

const LABEL_CHARS = 60;
const shortened = (text: string) =>
	text.length > LABEL_CHARS ? `${text.slice(0, LABEL_CHARS - 1).trimEnd()}…` : text;

export interface SendOptions {
	/**
	 * Leave a text an AI or a connected app wrote that the applicant has not used,
	 * marked or replaced. For a connected app that sets the sent date on its own:
	 * it would otherwise record as sent what nobody but it has read.
	 */
	keepUndecided?: boolean;
}

/**
 * The application went out: its cover letters and answers did too, each as it
 * reads now. Not its emails, which are sent one by one ("Mark as sent"), nor its
 * cheat sheets. A text that was already sent keeps the day it was.
 */
export async function markApplicationTextsSent(
	applicationId: number,
	sentOn: string,
	{ keepUndecided = false }: SendOptions = {}
): Promise<void> {
	for (const { vt, id, text } of await textsThatGoOut(applicationId)) {
		await ensureBaselineVersion(vt, id, text);
		const versions = await markedVersions(vt, id);
		const live = liveVersion(versions);
		if (!live || versions.some((v) => v.sent_on)) continue;
		if (keepUndecided && live.undecided) continue;
		await db.update(vt.table).set({ sent_on: sentOn }).where(eq(vt.id, live.id));
		await syncLiveText(vt, id);
	}
}

/**
 * What filling in an application's sent date is about to mark: the day, and
 * each text with the version that gets it. Kept with the change that does it, so
 * an undo takes back those marks and none the applicant set themselves.
 */
export interface SentMarks {
	on: string;
	/** `version` is null for a text that has none yet: marking it makes its first. */
	texts: { kind: 'letter' | 'question'; id: number; version: number | null }[];
	/** The texts it leaves unmarked (`keepUndecided`), by name. */
	left?: string[];
}

const kindOf = (vt: VersionBinding) => (vt === LETTER_VERSIONS ? 'letter' : 'question');

/** Read before `markApplicationTextsSent`, and it passes over the same texts. */
export async function sentMarksToMake(
	applicationId: number,
	on: string,
	{ keepUndecided = false }: SendOptions = {}
): Promise<SentMarks> {
	const texts: SentMarks['texts'] = [];
	const left: string[] = [];
	for (const { vt, id, label } of await textsThatGoOut(applicationId)) {
		const versions = await markedVersions(vt, id);
		if (versions.some((v) => v.sent_on)) continue;
		const live = liveVersion(versions);
		if (keepUndecided && live?.undecided) left.push(label);
		else texts.push({ kind: kindOf(vt), id, version: live?.id ?? null });
	}
	return { on, texts, ...(left.length > 0 ? { left } : {}) };
}

/** What a stored before-image says was marked, or null when it says nothing. */
export function storedSentMarks(value: unknown): SentMarks | null {
	const marks = value as Partial<SentMarks> | null | undefined;
	return typeof marks?.on === 'string' && Array.isArray(marks.texts) ? (marks as SentMarks) : null;
}

/** For the app that set the date: which texts it did not mark sent, and why. */
export function leftUnmarkedNote(value: unknown): string | null {
	const left = storedSentMarks(value)?.left ?? [];
	if (left.length === 0) return null;
	const one = left.length === 1;
	return (
		`Not marked as sent: ${left.join(', ')}. An AI wrote ${one ? 'it' : 'them'} and the ` +
		`applicant has not used or marked ${one ? 'it' : 'them'}, so whether ${one ? 'it' : 'they'} ` +
		`went out is theirs to say, with "Mark as sent" on ${one ? 'its page' : 'their pages'}. Tell them.`
	);
}

/** Take those marks back, for an undo. One that says another day by now is not ours. */
export async function unmarkApplicationTextsSent(
	applicationId: number,
	marks: SentMarks
): Promise<void> {
	for (const { vt, id } of await textsThatGoOut(applicationId)) {
		const marked = marks.texts.find((text) => text.kind === kindOf(vt) && text.id === id);
		if (!marked) continue;
		const version =
			marked.version ?? (await markedVersions(vt, id)).find((v) => !v.waiting)?.id ?? null;
		if (version === null) continue;
		await db
			.update(vt.table)
			.set({ sent_on: null })
			.where(and(eq(vt.fk, id), eq(vt.table.sent_on, marks.on), eq(vt.id, version)));
		await syncLiveText(vt, id);
	}
}

/**
 * The day the application went out was put right, or it did not go out after
 * all (`to` null): its letters and answers marked sent on that day follow. One
 * marked with another day has a day of its own, and keeps it.
 */
export async function moveApplicationTextsSent(
	applicationId: number,
	from: string,
	to: string | null
): Promise<void> {
	for (const { vt, id } of await textsThatGoOut(applicationId)) {
		const versions = await markedVersions(vt, id);
		if (!versions.some((v) => v.sent_on === from)) continue;
		await db
			.update(vt.table)
			.set({ sent_on: to })
			.where(and(eq(vt.fk, id), eq(vt.table.sent_on, from)));
		await syncLiveText(vt, id);
	}
}

/**
 * Mark the version an email went out as, from the Activity entry its sending was
 * logged as. For an import from before versions were marked: the version that
 * says what the entry says, else the text as it is now. The text stays what it
 * is, so a version written after the email went out is marked final.
 */
export async function markLoggedEmailSent(
	letterId: number,
	logged: { content: unknown; day: string }
): Promise<void> {
	const versions = await markedVersions(LETTER_VERSIONS, letterId);
	const live = liveVersion(versions);
	if (!live || versions.some((v) => v.sent_on)) return;
	const said = typeof logged.content === 'string' ? logged.content : '';
	const sent = versions.filter((v) => sameText(v.content, said)).at(-1) ?? live;
	await db
		.update(LETTER_VERSIONS.table)
		.set({ sent_on: logged.day })
		.where(eq(LETTER_VERSIONS.id, sent.id));
	if (sent.id !== live.id && !live.final) await setFinalVersion(LETTER_VERSIONS, letterId, live.id);
}
