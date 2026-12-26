/**
 * Remove the stored PDFs of anonymous resume versions that still name the
 * applicant.
 *
 * Making a version anonymous takes its older PDFs down. Before it did, they
 * stayed: the PDF link answers with the newest file, so most sit unseen behind
 * one made later, and a version whose PDFs were not made again since still
 * hands out the applicant's name. This finds what was left from that time.
 * How one is told apart is in `src/lib/server/profile/stored-version-pdfs.ts`.
 *
 * It prints ids and version slugs, never a name. A PDF marked "served" is the
 * one its link answers with: once it is gone, the link has an older anonymous
 * one to give or none, until the owner makes the PDFs again. A file something
 * else still uses, such as the CV sent with an application, is kept.
 *
 * Dry-run by default, and safe to run again.
 *
 *   # from cloud/oss, against whichever database SJS_DATABASE_URL points at
 *   npx dotenvx run -f ../.env -- npx tsx scripts/remove-named-pdfs.ts
 *   npx dotenvx run -f ../.env -- npx tsx scripts/remove-named-pdfs.ts --apply
 *
 *   # on a deployed server, in the app container (it deletes from uploads/)
 *   npx dotenvx run -- node dist-scripts/remove-named-pdfs.mjs --apply
 */

import { asc, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { profile_exports } from '#lib/server/db/schema.ts';
import { namedPdfs, removeNamedPdfs } from '#lib/server/profile/stored-version-pdfs.ts';

const APPLY = process.argv.includes('--apply');

async function main() {
	const profiles = await db
		.selectDistinct({ id: profile_exports.profile_id })
		.from(profile_exports)
		.where(eq(profile_exports.file_type, 'pdf'))
		.orderBy(asc(profile_exports.profile_id));

	let found = 0;
	let served = 0;
	let kept = 0;
	let left = 0;
	for (const { id } of profiles) {
		const { pdfs, files } = APPLY
			? await removeNamedPdfs(id)
			: { pdfs: await namedPdfs(id), files: null };
		for (const pdf of pdfs) {
			const parts = [pdf.slug, pdf.exportType, pdf.template, pdf.locale].filter(Boolean);
			console.log(
				`profile ${id}  export ${pdf.exportId}  ${parts.join(' / ')}${pdf.served ? '  (served)' : ''}`
			);
		}
		found += pdfs.length;
		served += pdfs.filter((pdf) => pdf.served).length;
		kept += files?.filesRetained ?? 0;
		for (const { path, error } of files?.failures ?? []) {
			left++;
			console.error(`  could not delete uploads/${path}: ${error}`);
		}
	}

	if (found > 0) console.log('');
	console.log(`${APPLY ? 'Removed' : 'Would remove'}: ${found} PDF(s), ${served} of them served.`);
	if (kept > 0) console.log(`Files kept because something else uses them: ${kept}`);
	if (left > 0) console.log(`Files left on disk, with nothing pointing at them: ${left}`);
	if (!APPLY) console.log('Dry run: nothing was removed. Add --apply to do it.');
	if (left > 0) process.exitCode = 1;
}

main()
	.then(() => process.exit())
	.catch((err) => {
		console.error(err);
		process.exit(1);
	});
