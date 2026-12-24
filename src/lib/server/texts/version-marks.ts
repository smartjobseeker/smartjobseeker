/**
 * Setting the marks on the versions of a letter or an answer: final and sent.
 * What they mean is in `$lib/texts/text-marks.ts`.
 */
import { and, asc, eq, isNotNull, ne } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { application_letters, application_questions } from '#lib/server/db/schema.ts';
import {
	ensureBaselineVersion,
	LETTER_VERSIONS,
	QUESTION_VERSIONS,
	readVersion,
	scoreVersionUse,
	syncLiveText,
	type VersionBinding
} from '#lib/server/ai-chat/entity-versions.ts';
import { today } from '#lib/application-records.ts';
import { liveVersion, type VersionMark } from '#lib/texts/text-marks.ts';

/** The versions of a text that hold one, with their marks, oldest first. */
export async function markedVersions(
	vt: VersionBinding,
	entityId: number
): Promise<{ id: number; content: string; final: boolean; sent_on: string | null }[]> {
	return await db
		.select({
			id: vt.id,
			content: vt.table.content,
			final: vt.table.final,
			sent_on: vt.table.sent_on
		})
		.from(vt.table)
		.where(and(eq(vt.fk, entityId), isNotNull(vt.table.content)))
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
				.where(and(eq(vt.fk, entityId), eq(vt.id, versionId), isNotNull(vt.table.content)));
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
			.set(mark === 'draft' ? { final: false } : { sent_on: mark === 'sent' ? today() : null })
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

/**
 * The application went out: its cover letters and answers did too, each as it
 * reads now. Not its emails, which are sent one by one ("Mark as sent"), nor its
 * cheat sheets. A text that was already sent keeps the day it was.
 */
export async function markApplicationTextsSent(
	applicationId: number,
	sentOn: string
): Promise<void> {
	const letters = await db
		.select({ id: application_letters.id, text: application_letters.content })
		.from(application_letters)
		.where(
			and(
				eq(application_letters.application_id, applicationId),
				eq(application_letters.letter_type, 'cover_letter'),
				isNotNull(application_letters.content),
				ne(application_letters.content, '')
			)
		);
	const answers = await db
		.select({ id: application_questions.id, text: application_questions.answer })
		.from(application_questions)
		.where(
			and(
				eq(application_questions.application_id, applicationId),
				isNotNull(application_questions.answer),
				ne(application_questions.answer, '')
			)
		);

	const texts = [
		...letters.map((letter) => ({ vt: LETTER_VERSIONS, ...letter })),
		...answers.map((answer) => ({ vt: QUESTION_VERSIONS, ...answer }))
	];
	for (const { vt, id, text } of texts) {
		const version = await versionToSend(vt, id, text);
		if (version === null) continue;
		await db.update(vt.table).set({ sent_on: sentOn }).where(eq(vt.id, version));
		await syncLiveText(vt, id);
	}
}

/** The version that goes out now, or null when the text has gone out before. */
async function versionToSend(
	vt: VersionBinding,
	entityId: number,
	text: string | null
): Promise<number | null> {
	await ensureBaselineVersion(vt, entityId, text);
	const versions = await markedVersions(vt, entityId);
	if (versions.some((v) => v.sent_on)) return null;
	return liveVersion(versions)?.id ?? null;
}
