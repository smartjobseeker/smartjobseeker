/**
 * Take two-step sign-in off an account from the server, for the two cases the
 * app itself cannot help with:
 *
 * - **The only admin is locked out.** Someone who has lost both the
 *   authenticator app and the backup codes is reset by an admin, on
 *   admin > Users. When that someone is the admin, nobody can reach that page.
 * - **`SJS_AUTH_SECRET` was changed.** Every stored secret and backup code is
 *   encrypted with it (`two_factors`), so after a change no code is accepted
 *   any more, for anyone who had two-step sign-in on. `--all` takes it off all
 *   of them at once; each turns it on again under Settings.
 *
 * It removes the second step and signs the account out everywhere. The
 * password is untouched, so this lets nobody in who could not sign in with
 * the password before. The account's address is told, unless `--no-mail`.
 * An admin or staff account gets its rights back only once two-step sign-in
 * is on again (`src/lib/server/auth/second-factor.ts`).
 *
 * Dry-run by default.
 *
 *   # from cloud/oss, against whichever database SJS_DATABASE_URL points at
 *   npx dotenvx run -f ../.env -- npx tsx scripts/reset-two-factor.ts someone@example.com
 *   npx dotenvx run -f ../.env -- npx tsx scripts/reset-two-factor.ts someone@example.com --apply
 *   npx dotenvx run -f ../.env -- npx tsx scripts/reset-two-factor.ts --all --apply
 *
 *   # on a deployed server, in the app container
 *   npx dotenvx run -- node dist-scripts/reset-two-factor.mjs someone@example.com --apply
 */

import { eq, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { two_factors, users } from '#lib/server/db/schema.ts';
import { resetSecondFactor, secondFactorNotice } from '#lib/server/auth/second-factor.ts';
import { sendEmail } from '#lib/server/email/index.ts';

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const ALL = args.includes('--all');
const MAIL = !args.includes('--no-mail');
const emails = args.filter((a) => !a.startsWith('--'));

async function main() {
	if (ALL === emails.length > 0) {
		console.error('Give one or more email addresses, or --all. Not both, and not neither.');
		process.exit(1);
	}

	// Everyone with a second step, confirmed or not: a secret asked for and
	// never confirmed is a row too, and is as unreadable after a secret change.
	const withSecondStep = await db
		.select({ id: users.id, email: users.email, enabled: users.twoFactorEnabled })
		.from(users)
		.leftJoin(two_factors, eq(two_factors.userId, users.id))
		.where(sql`${users.twoFactorEnabled} = true OR ${two_factors.id} IS NOT NULL`);

	const wanted = new Set(emails.map((e) => e.toLowerCase()));
	const targets = ALL
		? withSecondStep
		: withSecondStep.filter((u) => wanted.has(u.email.toLowerCase()));

	for (const email of wanted) {
		if (!targets.some((t) => t.email.toLowerCase() === email)) {
			console.log(`${email}: no account with two-step sign-in. Nothing to do.`);
		}
	}
	if (targets.length === 0) {
		console.log('No account to reset.');
		return;
	}

	for (const target of targets) {
		if (!APPLY) {
			console.log(`${target.email}: would turn two-step sign-in off and sign the account out.`);
			continue;
		}
		await resetSecondFactor(target.id);
		console.log(`${target.email}: two-step sign-in is off, and the account is signed out.`);
		if (MAIL) {
			await sendEmail(secondFactorNotice(target, 'reset')).catch((err) =>
				console.error(`${target.email}: reset, but the mail about it failed:`, err)
			);
		}
	}

	if (!APPLY) console.log('\nDry run. Add --apply to do it.');
}

main()
	.then(() => process.exit(0))
	.catch((err) => {
		console.error(err);
		process.exit(1);
	});
