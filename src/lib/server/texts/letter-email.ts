/**
 * What makes a letter of type `email` more than a letter: the Activity entry it
 * answers, and the Activity entry its sending leaves behind.
 *
 * An email on an application is written from that application's history and
 * becomes part of it. The two ends are kept as links on the letter
 * (`reply_to_record_id`, `sent_record_id`) rather than copied text, so an entry
 * edited on the Activity tab is the one the next draft reads, and deleting it
 * clears the link (both are `on delete set null`).
 */
import { and, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { application_letters, application_records, applications } from '#lib/server/db/schema.ts';
import { clampRecordTitle, deriveRecordTitle, today } from '#lib/application-records.ts';
import { entryStage, STAGE_COLUMNS } from '#lib/server/applications/status.ts';
import { deriveRecordMetadata } from '#lib/server/ai-chat/record-derivation.ts';
import { LETTER_VERSIONS } from '#lib/server/ai-chat/entity-versions.ts';
import { summarizeApplication } from '#lib/server/ai-chat/application-summary.ts';

import { markVersion } from './version-marks';

/**
 * The most of the replied-to message a prompt is given.
 *
 * Generous, because the whole point is the model answering every question in
 * it, and a question cut off is one it cannot answer. A long thread pasted in
 * as one entry still fits; a transcript of an hour's call would not, and is
 * not what an email replies to.
 */
const REPLY_TO_MAX_CHARS = 20_000;

/** The letter columns this module reads. */
type EmailLetter = {
	letter_type: string;
	application_id: number;
	reply_to_record_id: number | null;
};

/**
 * The `{{replyTo}}` block for an email prompt: the message it answers, whole.
 *
 * "" for any other letter type, for an email that starts a thread, and for a
 * link to an entry that is no longer on this application. The entry is also in
 * the application's records, but there it is one among many and may be
 * shortened to its digest; this says which one, and gives all of it.
 */
export async function replyToText(letter: EmailLetter): Promise<string> {
	if (letter.letter_type !== 'email' || letter.reply_to_record_id == null) return '';
	const record = await db.query.application_records.findFirst({
		where: and(
			eq(application_records.id, letter.reply_to_record_id),
			eq(application_records.application_id, letter.application_id)
		),
		columns: { title: true, content: true, event_date: true, contacts: true }
	});
	const content = record?.content?.trim();
	if (!record || !content) return '';

	const people = (record.contacts ?? [])
		.map((c) => (c.role ? `${c.name} (${c.role})` : c.name))
		.join(', ');
	const heading = [record.title, record.event_date, people].filter(Boolean).join(' · ');
	const body =
		content.length > REPLY_TO_MAX_CHARS
			? `${content.slice(0, REPLY_TO_MAX_CHARS)}\n\n[The rest of this message is cut off here.]`
			: content;

	return `## The message this email replies to

This is the message the applicant is answering. Answer every question in it.

**${heading}**

${body}`;
}

/**
 * Point an email at the entry it answers, or at none.
 *
 * The entry has to be on the same application: an id from anywhere else is
 * refused rather than stored, since the prompt would quietly drop it and the
 * applicant would think the email was answering it.
 */
export async function setReplyTo(
	letterId: number,
	applicationId: number,
	recordId: number | null
): Promise<{ ok: true } | { ok: false; error: string }> {
	if (recordId != null) {
		const record = await db.query.application_records.findFirst({
			where: and(
				eq(application_records.id, recordId),
				eq(application_records.application_id, applicationId)
			),
			columns: { id: true }
		});
		if (!record) return { ok: false, error: 'That entry is not on this application' };
	}
	await db
		.update(application_letters)
		.set({ reply_to_record_id: recordId, date_updated: new Date() })
		.where(
			and(
				eq(application_letters.id, letterId),
				eq(application_letters.application_id, applicationId)
			)
		);
	return { ok: true };
}

export type MarkSentResult =
	{ ok: true; recordId: number; alreadyLogged: boolean } | { ok: false; error: string };

/**
 * Mark an email sent: log the text as it stands as a Message on the Activity
 * tab, and link the letter to it.
 *
 * The app does not send mail; the applicant does, from their own client. This
 * is them saying they did, and it is what puts the email into the history the
 * summary, the cheat sheets and the next email read. Logged once: a second call
 * returns the entry the first one wrote, as long as it still exists. If they
 * deleted it, marking sent again logs the text anew.
 *
 * Runs the same two passes as every other way an entry is added (derivation,
 * then the application summary), with the type and the title passed as decided
 * so derivation does not overwrite them.
 */
export async function markEmailSent(
	letterId: number,
	applicationId: number,
	profileId: number
): Promise<MarkSentResult> {
	const letter = await db.query.application_letters.findFirst({
		where: and(
			eq(application_letters.id, letterId),
			eq(application_letters.application_id, applicationId)
		),
		columns: { letter_type: true, title: true, content: true, sent_record_id: true }
	});
	if (!letter) return { ok: false, error: 'Email not found' };
	if (letter.letter_type !== 'email')
		return { ok: false, error: 'Only an email can be marked sent' };

	if (letter.sent_record_id != null) {
		const logged = await db.query.application_records.findFirst({
			where: eq(application_records.id, letter.sent_record_id),
			columns: { id: true }
		});
		if (logged) return { ok: true, recordId: logged.id, alreadyLogged: true };
	}

	const content = letter.content?.trim();
	if (!content) return { ok: false, error: 'The email is empty' };

	const app = await db.query.applications.findFirst({
		where: and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)),
		columns: { id: true, ...STAGE_COLUMNS }
	});
	if (!app) return { ok: false, error: 'Application not found' };

	const named = letter.title?.trim();
	const [created] = await db
		.insert(application_records)
		.values({
			application_id: applicationId,
			// What the applicant sent is a message like any other on the thread; the
			// contacts derivation fills in say who it went to.
			record_type: 'message',
			title: named ? clampRecordTitle(named) : deriveRecordTitle(content),
			content,
			step: entryStage(app),
			event_date: today(),
			extraction_status: 'none',
			source_meta: { from_letter: letterId },
			date_created: new Date()
		})
		.returning({ id: application_records.id });

	await db
		.update(application_letters)
		.set({ sent_record_id: created.id, date_updated: new Date() })
		.where(eq(application_letters.id, letterId));
	await markVersion(LETTER_VERSIONS, letterId, null, 'sent', content);

	await deriveRecordMetadata(created.id, profileId, {
		decided: { title: !!named, record_type: true, event_date: true }
	});
	await summarizeApplication(applicationId, profileId);

	return { ok: true, recordId: created.id, alreadyLogged: false };
}
