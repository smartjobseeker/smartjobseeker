#!/usr/bin/env npx tsx
/**
 * Move every stored relay address onto this instance's relay domain.
 *
 * Relay addresses (`verify-<token>@<domain>`) are made on
 * `SJS_VERIFY_EMAIL_DOMAIN` (`verifyDomain()` in
 * `#lib/server/email/verification-relay.ts`). Changing that setting changes
 * only the addresses made afterwards; the ones already stored keep their old
 * domain, and the import pages go on showing it. This rewrites them, keeping
 * each token, so routing finds the same profile under the new address.
 *
 * Whoever gave an old address to a job board has to give the new one there
 * too: the board keeps sending to the old domain otherwise.
 *
 * Prints counts per domain only: an address is the whole of its secret.
 * Dry run by default. In the app container:
 *
 *   npx tsx scripts/rewrite-relay-domain.ts                     # dev
 *   node dist-scripts/rewrite-relay-domain.mjs [--apply]        # a deployed box
 */
import { sql } from 'drizzle-orm';
import { queryRawDirect } from '#lib/server/db/index.ts';
import { verifyDomain } from '#lib/server/email/verification-relay.ts';

const apply = process.argv.slice(2).includes('--apply');

async function main() {
	const domain = verifyDomain();
	console.log(`Relay domain: ${domain}`);
	console.log(`Mode:         ${apply ? 'APPLY' : 'dry run (pass --apply to write)'}\n`);

	const rows = await queryRawDirect<{ domain: string; addresses: string }>(sql`
    SELECT split_part(full_address, '@', 2) AS domain, count(*)::text AS addresses
    FROM verification_email_addresses
    GROUP BY 1 ORDER BY 1
  `);
	for (const row of rows) {
		console.log(`  @${row.domain}: ${row.addresses}${row.domain === domain ? ' (already)' : ''}`);
	}

	const toMove = rows
		.filter((row) => row.domain !== domain)
		.reduce((sum, row) => sum + Number(row.addresses), 0);
	console.log(`\nTo move: ${toMove}`);

	if (!apply || toMove === 0) {
		if (!apply) console.log('Dry run: nothing written.');
		return;
	}

	const moved = await queryRawDirect<{ id: number }>(sql`
    UPDATE verification_email_addresses
    SET full_address = 'verify-' || email_token || '@' || ${domain}
    WHERE full_address <> 'verify-' || email_token || '@' || ${domain}
    RETURNING id
  `);
	console.log(`Moved: ${moved.length}`);
}

main()
	.then(() => process.exit(0))
	.catch((err) => {
		console.error(err);
		process.exit(1);
	});
