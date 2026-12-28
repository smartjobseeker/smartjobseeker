import { and, inArray, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { mailboxOf, sameProviderDomains } from '#lib/server/email/mailbox.ts';

/**
 * The account whose address arrives in the same mailbox as this one, or null.
 * `exceptUserId`: the account that is asking.
 *
 * The query leaves out every mark a provider may ignore, which finds a few too
 * many; `mailboxOf` says which of those are really the same.
 */
export async function accountAtMailbox(
	address: string,
	exceptUserId?: string
): Promise<{ id: string; email: string } | null> {
	const mailbox = mailboxOf(address);
	const at = mailbox.lastIndexOf('@');
	if (at < 1) return null;
	const found = await db
		.select({ id: users.id, email: users.email })
		.from(users)
		.where(
			and(
				inArray(
					sql<string>`split_part(lower(${users.email}), '@', 2)`,
					sameProviderDomains(mailbox.slice(at + 1))
				),
				sql`regexp_replace(split_part(lower(${users.email}), '@', 1), '[+].*$|[._-]', '', 'g') = ${mailbox
					.slice(0, at)
					.replace(/\+.*$|[._-]/g, '')}`
			)
		);
	return found.find((u) => u.id !== exceptUserId && mailboxOf(u.email) === mailbox) ?? null;
}
