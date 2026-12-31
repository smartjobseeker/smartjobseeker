import { dbDirect as db } from '#lib/server/db/index.ts';
import { application_records } from '#lib/server/db/schema.ts';
import { clampRecordTitle, deriveRecordTitle, today } from '#lib/application-records.ts';
import type { StatusFacts } from '#lib/application-status.ts';
import { deriveRecordMetadata } from '#lib/server/ai-chat/record-derivation.ts';
import { summarizeApplication } from '#lib/server/ai-chat/application-summary.ts';
import { entryStage } from './status.ts';

/**
 * Put a note on the application's timeline and let the rest of it hear.
 *
 * The note box and "not right?" on the Key facts card and a correction to the
 * pay all land here, as a `note` entry: the kind the
 * summariser reads as the applicant's own words, above whatever the documents
 * around it say. The same passes as the Activity composer, in its order:
 * derivation first (a title for a long note, the people it names), then the
 * summariser, which rebuilds the key facts with this note in them. The type is
 * passed as decided so derivation cannot re-file a note as a message, and a
 * correction's title as well, so it stays findable as one on the timeline.
 */
export async function addNoteEntry(
	app: StatusFacts & { id: number },
	profileId: number,
	content: string,
	title?: string
): Promise<void> {
	const [created] = await db
		.insert(application_records)
		.values({
			application_id: app.id,
			record_type: 'note',
			title: title ? clampRecordTitle(title) : deriveRecordTitle(content),
			content,
			step: entryStage(app),
			event_date: today(),
			extraction_status: 'none',
			date_created: new Date()
		})
		.returning({ id: application_records.id });

	await deriveRecordMetadata(created.id, profileId, {
		decided: { record_type: true, title: !!title }
	});
	await summarizeApplication(app.id, profileId);
}
