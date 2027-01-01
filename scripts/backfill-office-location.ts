/**
 * Give imported jobs back the location the importer threw away.
 *
 * "Berlin, Germany (Hybrid)" was taken for a way of working and not for a
 * place, so the job was stored without a location (`placeOfLocation`, fixed
 * 2027-01-01). The answer the location was read from is still in `ai_chats`,
 * so this needs no model call.
 *
 * Only fills an empty location, and only when the stored answer is a text that
 * bug dropped: a job whose location is empty for another reason stays empty.
 * The preference fit of each job is worked out again, which lowers the score
 * of a hybrid job abroad. Safe to re-run. Dry-run by default.
 *
 *   docker compose exec app node dist-scripts/backfill-office-location.mjs
 *   docker compose exec app node dist-scripts/backfill-office-location.mjs --apply
 */

import { and, eq, isNull } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { ai_chats, jobs } from '#lib/server/db/schema.ts';
import { droppedPlace } from '#lib/data/job-normalize.ts';
import { classifyRegion } from '#lib/data/job-taxonomy.ts';
import { refreshPreferenceFit } from '#lib/server/job/preference-fit-store.ts';
import { fitPlaces } from '#lib/server/jobs/fit-places.ts';

const APPLY = process.argv.includes('--apply');

/** The location in a stored answer, or null when it holds none or is not JSON. */
function locationIn(response: string | null): string | null {
	try {
		const location = JSON.parse(response ?? '')?.location;
		return typeof location === 'string' ? location : null;
	} catch {
		return null;
	}
}

async function main() {
	const rows = await db
		.select({ id: jobs.id, response: ai_chats.response })
		.from(jobs)
		.innerJoin(ai_chats, eq(ai_chats.id, jobs.ai_chat_extraction))
		.where(and(isNull(jobs.office_location), eq(jobs.created_manually, false)));

	const changes = rows.flatMap(({ id, response }) => {
		const read = locationIn(response);
		const place = droppedPlace(read);
		return read && place ? [{ id, read, place: fitPlaces(place) }] : [];
	});

	console.log(`${rows.length} imported jobs without a location, ${changes.length} to restore.`);
	for (const c of changes) console.log(`  #${c.id}  ${c.read}  ->  ${c.place}`);

	if (!APPLY) {
		console.log('\nDry run: re-run with --apply to write these.');
		return;
	}

	for (const { id, place } of changes) {
		await db
			.update(jobs)
			.set({ office_location: place, region: classifyRegion(place) })
			.where(and(eq(jobs.id, id), isNull(jobs.office_location)));
		await refreshPreferenceFit({ jobId: id });
	}
	console.log(`\nRestored ${changes.length} jobs.`);
}

main()
	.then(() => process.exit(0))
	.catch((err) => {
		console.error(err);
		process.exit(1);
	});
