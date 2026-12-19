/**
 * Seed `ats_boards` from scripts/data/ats-slugs.json: the live boards of the
 * four providers we fetch, taken once from open-jobs' slugs.json (CC0,
 * generated 2026-09-09). A starting list, not a dependency: the sweep retires
 * boards that 404, and boards users add (planning/ATS-FEEDS.md Phase 3) grow
 * it from there.
 *
 * Idempotent: a board already present keeps its row and its status.
 *
 *   npm run ats:seed                       # all four providers
 *   npm run ats:seed -- --provider lever   # one
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { ats_boards } from '#lib/server/db/schema.ts';
import { ATS_PROVIDERS, type AtsProvider } from '#lib/server/ats/index.ts';

interface SlugFile {
	generated_at: string;
	source: string;
	providers: Record<string, string[]>;
}

const { values: opts } = parseArgs({
	options: {
		provider: { type: 'string' },
		file: { type: 'string', default: new URL('./data/ats-slugs.json', import.meta.url).pathname }
	}
});

async function main() {
	const file = JSON.parse(readFileSync(opts.file, 'utf8')) as SlugFile;
	const providers = (opts.provider ? [opts.provider] : ATS_PROVIDERS) as AtsProvider[];
	console.log(`slugs from ${file.generated_at}: ${file.source}`);

	for (const provider of providers) {
		const slugs = file.providers[provider] ?? [];
		if (!ATS_PROVIDERS.includes(provider)) throw new Error(`Unknown provider ${provider}`);
		let inserted = 0;
		for (let i = 0; i < slugs.length; i += 500) {
			// Slugs are case-insensitive at every provider; the seed carried 143
			// pairs that differed only in case, and each came back as two boards.
			const rows = [...new Set(slugs.slice(i, i + 500).map((s) => s.toLowerCase()))].map(
				(slug) => ({ provider, slug, source: 'seed' })
			);
			const res = await db
				.insert(ats_boards)
				.values(rows)
				.onConflictDoNothing({ target: [ats_boards.provider, ats_boards.slug] })
				.returning({ id: ats_boards.id });
			inserted += res.length;
		}
		console.log(`${provider}: ${slugs.length} slugs, ${inserted} new boards`);
	}
}

main()
	.then(() => process.exit(0))
	.catch((err) => {
		console.error(err);
		process.exit(1);
	});
