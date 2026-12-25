/**
 * Mark the letters and answers of applications sent before versions had marks.
 *
 * Without a "sent" on them a new version replaces the text, and the page cannot
 * show what the employer has. Only what is certain is marked
 * (src/lib/server/texts/sent-backfill.ts); the rest is listed with the reason, for
 * the applicant's own "Mark as sent". Emails are left out: migration 0153 did those.
 *
 * What a text says does not change: the version marked is the one it says already.
 * Safe to re-run. Dry-run by default. It prints ids and dates, never a text.
 *
 *   # from cloud/oss, against whichever DB SJS_DATABASE_URL points at
 *   npx dotenvx run -f ../.env -- npx tsx scripts/backfill-sent-texts.ts
 *   npx dotenvx run -f ../.env -- npx tsx scripts/backfill-sent-texts.ts --apply
 */

import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import {
	application_letters,
	application_questions,
	application_status_log,
	applications
} from '#lib/server/db/schema.ts';
import {
	hasText,
	LETTER_VERSIONS,
	QUESTION_VERSIONS,
	type VersionBinding
} from '#lib/server/ai-chat/entity-versions.ts';
import { sentVersionAfterTheFact, type TextToMark } from '#lib/server/texts/sent-backfill.ts';

const APPLY = process.argv.includes('--apply');

async function versionsOf(vt: VersionBinding, id: number): Promise<TextToMark['versions']> {
	return await db
		.select({
			id: vt.id,
			content: vt.table.content,
			made: vt.table.date_created,
			final: vt.table.final,
			sent_on: vt.table.sent_on,
			waiting: vt.table.waiting,
			undecided: vt.table.undecided,
			source: vt.table.source
		})
		.from(vt.table)
		.where(and(eq(vt.fk, id), hasText(vt)))
		.orderBy(asc(vt.id));
}

async function textsOf(applicationId: number) {
	const letters = await db
		.select({
			id: application_letters.id,
			text: application_letters.content,
			changed: application_letters.date_updated
		})
		.from(application_letters)
		.where(
			and(
				eq(application_letters.application_id, applicationId),
				eq(application_letters.letter_type, 'cover_letter')
			)
		)
		.orderBy(asc(application_letters.id));
	const answers = await db
		.select({
			id: application_questions.id,
			text: application_questions.answer,
			changed: application_questions.date_updated
		})
		.from(application_questions)
		.where(eq(application_questions.application_id, applicationId))
		.orderBy(asc(application_questions.id));
	const written = letters.filter((letter) => letter.text?.trim());
	return [
		...written.map((row) => ({
			...row,
			kind: 'letter' as const,
			vt: LETTER_VERSIONS,
			name: `letter ${row.id}`,
			hasRival: written.length > 1
		})),
		...answers
			.filter((answer) => answer.text?.trim())
			.map((row) => ({
				...row,
				kind: 'answer' as const,
				vt: QUESTION_VERSIONS,
				name: `answer ${row.id}`,
				hasRival: false
			}))
	];
}

async function main() {
	const sent = await db
		.select({
			id: applications.id,
			sentOn: applications.application_sent_date,
			status: applications.status,
			step: applications.status_step
		})
		.from(applications)
		.where(isNotNull(applications.application_sent_date))
		.orderBy(asc(applications.id));

	let marked = 0;
	const unclear = new Map<string, string[]>();
	for (const { id, sentOn, status, step } of sent) {
		if (!sentOn) continue;
		const entries = await db
			.select({
				at: application_status_log.date_created,
				status: application_status_log.to_status,
				step: application_status_log.step
			})
			.from(application_status_log)
			.where(eq(application_status_log.application, id))
			.orderBy(asc(application_status_log.id));
		const log = entries.flatMap((entry) => (entry.at ? [{ ...entry, at: entry.at }] : []));

		for (const { vt, name, id: textId, ...text } of await textsOf(id)) {
			const versions = await versionsOf(vt, textId);
			const found = sentVersionAfterTheFact({ sentOn, status, step, log }, { ...text, versions });
			if (!found) continue;
			if ('unclear' in found) {
				const names = unclear.get(found.unclear) ?? [];
				unclear.set(found.unclear, [...names, `${name} (application ${id})`]);
				continue;
			}
			if (APPLY) {
				await db
					.update(vt.table)
					.set({ sent_on: sentOn })
					.where(and(eq(vt.id, found.version), isNull(vt.table.sent_on)));
			}
			marked++;
			console.log(
				`${APPLY ? 'Marked' : 'Would mark'} ${name}, version ${found.version}, ` +
					`sent ${sentOn} (application ${id})`
			);
		}
	}

	console.log(`\n${APPLY ? 'Marked' : 'Would mark'} ${marked} text(s).`);
	for (const [reason, names] of unclear) {
		console.log(`Left alone, ${reason}: ${names.join(', ')}`);
	}
	if (!APPLY) console.log('\nDry run. Re-run with --apply to mark them.');
}

main()
	.then(() => process.exit(0))
	.catch((e) => {
		console.error(e);
		process.exit(1);
	});
