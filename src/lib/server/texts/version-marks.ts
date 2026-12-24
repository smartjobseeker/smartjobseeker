/**
 * Setting the marks on the versions of a letter or an answer: final and sent.
 * What they mean is in `$lib/texts/text-marks.ts`.
 */
import { and, asc, eq, ne } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { application_letters, application_questions } from '#lib/server/db/schema.ts';
import {
	ensureBaselineVersion,
	hasText,
	LETTER_VERSIONS,
	QUESTION_VERSIONS,
	readVersion,
	scoreVersionUse,
	syncLiveText,
	type VersionBinding
} from '#lib/server/ai-chat/entity-versions.ts';
import { today } from '#lib/application-records.ts';
import { liveVersion, type VersionMark } from '#lib/texts/text-marks.ts';
import { sameText } from '#lib/utils/same-text.ts';

/** The versions of a text that hold one, with their marks, oldest first. */
export async function markedVersions(
	vt: VersionBinding,
	entityId: number
): Promise<
	{ id: number; content: string; final: boolean; sent_on: string | null; waiting: boolean }[]
> {
	return await db
		.select({
			id: vt.id,
			content: vt.table.content,
			final: vt.table.final,
			sent_on: vt.table.sent_on,
			waiting: vt.table.waiting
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
			.set({ final: false })
			.where(and(eq(vt.fk, entityId), eq(vt.table.final, true)));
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
 * Set one mark on one version of a text. `versionId` null is whichever version
 * is the text now; a row without any gets its text as the first one. False
 * when there is no such version with a text.
 */
export async function markVersion(
	vt: VersionBinding,
	entityId: number,
	versionId: number | null,
	mark: VersionMark,
	committed: string | null
): Promise<boolean> {
	if (versionId === null) {
		await ensureBaselineVersion(vt, entityId, committed);
		versionId = liveVersion(await markedVersions(vt, entityId))?.id ?? null;
	}
	const version = versionId === null ? null : await readVersion(vt, entityId, versionId);
	if (!version?.content) return false;

	if (mark === 'final') await setFinalVersion(vt, entityId, version.id);
	else {
		await db
			.update(vt.table)
			.set(
				mark === 'draft'
					? { final: false }
					: mark === 'accepted'
						? { waiting: false }
						: { sent_on: mark === 'sent' ? today() : null }
			)
			.where(and(eq(vt.fk, entityId), eq(vt.id, version.id)));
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

/** The cover letters and answers of an application that hold a text. */
async function textsThatGoOut(
	applicationId: number
): Promise<{ vt: VersionBinding; id: number; text: string | null }[]> {
	const letters = await db
		.select({ id: application_letters.id, text: application_letters.content })
		.from(application_letters)
		.where(
			and(
				eq(application_letters.application_id, applicationId),
				eq(application_letters.letter_type, 'cover_letter'),
				ne(application_letters.content, '')
			)
		);
	const answers = await db
		.select({ id: application_questions.id, text: application_questions.answer })
		.from(application_questions)
		.where(
			and(
				eq(application_questions.application_id, applicationId),
				ne(application_questions.answer, '')
			)
		);
	return [
		...letters.map((letter) => ({ vt: LETTER_VERSIONS, ...letter })),
		...answers.map((answer) => ({ vt: QUESTION_VERSIONS, ...answer }))
	];
}

/**
 * The application went out: its cover letters and answers did too, each as it
 * reads now. Not its emails, which are sent one by one ("Mark as sent"), nor its
 * cheat sheets. A text that was already sent keeps the day it was.
 */
export async function markApplicationTextsSent(
	applicationId: number,
	sentOn: string
): Promise<void> {
	for (const { vt, id, text } of await textsThatGoOut(applicationId)) {
		await ensureBaselineVersion(vt, id, text);
		const versions = await markedVersions(vt, id);
		const live = liveVersion(versions);
		if (!live || versions.some((v) => v.sent_on)) continue;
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
}

const kindOf = (vt: VersionBinding) => (vt === LETTER_VERSIONS ? 'letter' : 'question');

/** Read before `markApplicationTextsSent`, and it passes over the same texts. */
export async function sentMarksToMake(applicationId: number, on: string): Promise<SentMarks> {
	const texts: SentMarks['texts'] = [];
	for (const { vt, id } of await textsThatGoOut(applicationId)) {
		const versions = await markedVersions(vt, id);
		if (versions.some((v) => v.sent_on)) continue;
		texts.push({ kind: kindOf(vt), id, version: liveVersion(versions)?.id ?? null });
	}
	return { on, texts };
}

/** What a stored before-image says was marked, or null when it says nothing. */
export function storedSentMarks(value: unknown): SentMarks | null {
	const marks = value as Partial<SentMarks> | null | undefined;
	return typeof marks?.on === 'string' && Array.isArray(marks.texts) ? (marks as SentMarks) : null;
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
