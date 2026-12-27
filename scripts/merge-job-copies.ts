#!/usr/bin/env npx tsx
/**
 * Fold the copies of one posting that imports stored before 2026-12-27 into
 * one job (`$lib/server/jobs/merge-copies.ts` says which, and what is kept).
 *
 * Dry run by default: it lists every group and changes nothing. Applying
 * deletes the copies and is NOT reversible, so back the database up first.
 * Each group is one transaction, and a second run finds nothing left.
 *
 * Stop the imports while it applies, or run it between them: a job a run is
 * writing to at that moment could be one of the copies.
 *
 * From cloud/:
 *
 *   npm run db:merge-job-copies                # dry run
 *   npm run db:merge-job-copies -- --apply
 */
import { findCopies, mergeCopies } from '#lib/server/jobs/merge-copies.ts';

const apply = process.argv.includes('--apply');

async function main() {
	const groups = (await findCopies()).sort((a, b) => b.drop.length - a.drop.length);
	const copies = groups.reduce((n, g) => n + g.drop.length, 0);

	for (const group of groups) {
		const { keep, drop, date_posted, source_url, status, text_from, skills_from, facts_from } =
			group;
		const all = [keep, ...drop];
		const others = [...new Set(all.map((c) => c.company))].filter((c) => c !== keep.company);
		const notes = [
			keep.applied && 'applied to',
			keep.marked && 'marked',
			date_posted !== keep.date_posted && `date ${keep.date_posted} -> ${date_posted}`,
			source_url !== keep.source_url && 'URL from a copy',
			status !== keep.status && `${keep.status} -> ${status}`,
			text_from &&
				`text from #${text_from.id} (${keep.job_description?.length ?? 0} -> ${text_from.job_description?.length ?? 0} characters)`,
			skills_from && `skills from #${skills_from.id}`,
			(text_from || skills_from) && 'scored again',
			...Object.entries(facts_from).map(([fact, from]) => `${fact} from #${from.id}`),
			others.length > 0 && `also as: ${others.join(' / ')}`,
			drop.filter((c) => c.applied).length > 0 &&
				`${drop.filter((c) => c.applied).length} more applied to`
		].filter(Boolean);
		console.log(
			`#${keep.id} + ${drop.length}  ${keep.platform}  ${keep.company}: ${keep.title}` +
				(notes.length ? `  [${notes.join('; ')}]` : '')
		);
	}

	const perPlatform = new Map<string, number>();
	for (const g of groups) {
		const name = g.keep.platform ?? '(none)';
		perPlatform.set(name, (perPlatform.get(name) ?? 0) + g.drop.length);
	}
	console.log(`\n${groups.length} postings stored more than once, ${copies} copies to fold`);
	for (const [name, n] of perPlatform) console.log(`  ${name.padEnd(20)} ${n}`);

	if (!apply) {
		console.log('\nDry run: nothing written. Pass --apply to fold them.');
		return;
	}
	let done = 0;
	for (const group of groups) {
		await mergeCopies(group);
		done += group.drop.length;
	}
	console.log(`\nFolded ${done} copies into ${groups.length} jobs.`);
}

main()
	.then(() => process.exit(0))
	.catch((err) => {
		console.error(err);
		process.exit(1);
	});
