/**
 * Invite the first admin of an empty instance, from the server.
 *
 * Invites come from an admin (admin > Users), and with registration closed
 * (`SJS_REGISTRATION_OPEN`, off by default) nobody can sign up either. So a
 * new instance has no way in through the app: this writes the same invite the
 * admin page writes, with admin rights, and prints its link instead of mailing
 * it. Opening registration for a minute would also work, and would let in
 * whoever else found the form in that minute.
 *
 * Only for the first one: it refuses once any admin exists, since from then on
 * the admin page does this and records who invited whom. The rights are held
 * back until two-step sign-in is on (`auth/second-factor.ts`), as for any
 * admin.
 *
 * The link opens on `SJS_APP_URL_HOST`, so run it once that name reaches this
 * server. It is valid for a day, and running it again replaces it.
 *
 *   # on a deployed server, in the app container
 *   npx dotenvx run -- node dist-scripts/invite-first-admin.mjs someone@example.com
 *
 *   # from cloud/oss, against whichever database SJS_DATABASE_URL points at
 *   npx dotenvx run -f ../.env -- npx tsx scripts/invite-first-admin.ts someone@example.com
 */

import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { users, verifications } from '#lib/server/db/schema.ts';
import { getEnv } from '#lib/tools/get-env.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

async function main() {
	const args = process.argv.slice(2);
	const email = args.find((a) => !a.startsWith('--'))?.trim();
	if (!email || !email.includes('@') || args.length !== 1) {
		console.error('Give one email address: invite-first-admin.mjs someone@example.com');
		process.exit(1);
	}

	const admin = await db.query.users.findFirst({ where: eq(users.is_admin, true) });
	if (admin) {
		console.error('This instance has an admin already. Invite from admin > Users instead.');
		process.exit(1);
	}

	const existing = await db.query.users.findFirst({ where: eq(users.email, email) });
	if (existing) {
		console.error(`${email} has an account already. This script only makes new ones.`);
		process.exit(1);
	}

	const token = randomUUID();
	const identifier = `invite:${email}`;
	await db.transaction(async (tx) => {
		await tx.delete(verifications).where(eq(verifications.identifier, identifier));
		await tx.insert(verifications).values({
			id: randomUUID(),
			identifier,
			value: JSON.stringify({
				token,
				name: '',
				is_approved: true,
				is_staff: false,
				is_admin: true
			}),
			expiresAt: new Date(Date.now() + DAY_MS),
			createdAt: new Date()
		});
	});

	const baseUrl = getEnv('SJS_APP_URL_HOST', 'http://localhost:5173');
	console.log(`Invite for ${email}, valid for a day:\n`);
	console.log(`  ${baseUrl}/signup/invite?token=${token}\n`);
	console.log('Set a password there, then turn on two-step sign-in under Settings:');
	console.log('the admin rights hold back until it is on.');
}

main()
	.then(() => process.exit(0))
	.catch((err) => {
		console.error(err);
		process.exit(1);
	});
