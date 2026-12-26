/**
 * Sign every account out, and end every device key, connected-app key and
 * emailed link.
 *
 * For the day the database, or a copy of it, may be in someone else's hands.
 * A session, a device key, a connected-app key and an unexpired link from an
 * email (a password reset, an invitation) each let their holder act as the
 * account without its password, and all four are rows in the database. So
 * all four go:
 *
 * - every sign-in session is deleted: everybody signs in again;
 * - every device key is revoked and its device dropped from the tunnel: each
 *   desktop app and browser image has to be connected anew;
 * - every connected-app key is revoked: each assistant has to be connected
 *   anew;
 * - every pending code and link is deleted: a password reset or an email
 *   change that was under way is asked for again, and an invitation that was
 *   not accepted yet is sent again.
 *
 * Passwords are not changed: they are stored as hashes, and forcing new ones
 * means telling everyone first. Two-step sign-in stays as each account has it.
 * Share links stay too. They open only what their owner chose to publish,
 * and ending them would break every CV a user has sent out.
 *
 * Dry-run by default: it counts what it would end.
 *
 *   # from cloud/oss, against whichever database SJS_DATABASE_URL points at
 *   npx dotenvx run -f ../.env -- npx tsx scripts/sign-everyone-out.ts
 *   npx dotenvx run -f ../.env -- npx tsx scripts/sign-everyone-out.ts --apply
 *
 *   # on a deployed server, in the app container
 *   npx dotenvx run -- node dist-scripts/sign-everyone-out.mjs --apply
 */

import { count, eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	api_keys,
	mcp_keys,
	mcp_oauth_codes,
	sessions,
	verifications
} from '#lib/server/db/schema.ts';
import { disconnectDevice } from '#lib/server/tunnel-control.ts';

const APPLY = process.argv.includes('--apply');

async function main() {
	const [[signIns], [deviceKeys], [appKeys], [links]] = await Promise.all([
		db.select({ n: count() }).from(sessions),
		db.select({ n: count() }).from(api_keys).where(eq(api_keys.revoked, false)),
		db.select({ n: count() }).from(mcp_keys).where(eq(mcp_keys.revoked, false)),
		db.select({ n: count() }).from(verifications)
	]);

	console.log(`Sign-in sessions:           ${signIns.n}`);
	console.log(`Device keys in use:         ${deviceKeys.n}`);
	console.log(`Connected-app keys in use:  ${appKeys.n}`);
	console.log(`Pending codes and links:    ${links.n}`);

	if (!APPLY) {
		console.log('\nDry run: nothing was ended. Add --apply to end all of them.');
		return;
	}

	await db.delete(sessions);
	await db.delete(verifications);
	await db.update(mcp_keys).set({ revoked: true }).where(eq(mcp_keys.revoked, false));
	// An app someone allowed a minute ago holds a code it has not traded yet,
	// and would come out of this with a new connection.
	await db.delete(mcp_oauth_codes);
	const revoked = await db
		.update(api_keys)
		.set({ revoked: true })
		.where(eq(api_keys.revoked, false))
		.returning({ id: api_keys.id });
	// A device key is checked when its device connects and not again, so a
	// device that is connected now stays so on a revoked key until it is
	// dropped. Best effort: with the tunnel server down there is nothing to drop.
	for (const key of revoked) await disconnectDevice(key.id);

	console.log('\nDone. Everybody signs in again and connects their devices and apps anew.');
	console.log('If a device could not be dropped (a warning above), restart the worker.');
}

main()
	.then(() => process.exit(0))
	.catch((err) => {
		console.error(err);
		process.exit(1);
	});
