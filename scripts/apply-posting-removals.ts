/**
 * Run the list of people who asked to be taken out of job postings over what
 * is stored, by hand.
 *
 * The worker does this by itself: a few minutes after an entry is added on
 * admin > Removal Requests, and once a day after that. This is the same pass
 * for the times someone wants to see first what it would change, or does not
 * want to wait for the worker.
 *
 * What a pass cleans and what it leaves is in
 * `src/lib/server/jobs/apply-removals.ts`.
 *
 * Dry-run by default.
 *
 *   # from cloud/oss, against whichever database SJS_DATABASE_URL points at
 *   npx dotenvx run -f ../.env -- npx tsx scripts/apply-posting-removals.ts
 *   npx dotenvx run -f ../.env -- npx tsx scripts/apply-posting-removals.ts --apply
 *
 *   # on a deployed server, in the app container
 *   npx dotenvx run -- node dist-scripts/apply-posting-removals.mjs --apply
 */

import { applyRemovals } from '#lib/server/jobs/apply-removals.ts';
import { listRemovals } from '#lib/server/jobs/posting-removals.ts';

const APPLY = process.argv.includes('--apply');

async function main() {
	const entries = await listRemovals();
	if (entries.length === 0) {
		console.log('Nobody is on the list. Nothing to do.');
		return;
	}
	console.log(`${entries.length} request(s) on the list.`);

	const pass = await applyRemovals({ dryRun: !APPLY });
	const verb = APPLY ? 'Cleaned' : 'Would clean';
	console.log(`${verb}:`);
	console.log(`  imported postings:            ${pass.jobs}`);
	console.log(`  feed postings:                ${pass.feedPostings}`);
	console.log(
		`  copies of them:               ${pass.copies}  (match texts, results pages, stored AI readings)`
	);
	console.log(`  search vectors dropped:       ${pass.vectors}`);
	console.log(`Left alone, users' own AI texts that name them: ${pass.leftInUsersTexts}`);
	if (pass.sample.length > 0) {
		console.log('Some of the postings:');
		for (const job of pass.sample) {
			console.log(
				`  #${job.id}  ${job.title ?? '(no title)'}  at ${job.company ?? '(no company)'}`
			);
		}
	}
	if (!APPLY) console.log('\nDry run: nothing was changed. Add --apply to do it.');
}

main()
	.then(() => process.exit(0))
	.catch((err) => {
		console.error(err);
		process.exit(1);
	});
