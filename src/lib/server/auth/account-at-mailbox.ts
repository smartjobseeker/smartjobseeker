import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import {
	mailboxOf,
	sameProviderDomains,
	subdomainOf,
	tagMarks
} from '#lib/server/email/mailbox.ts';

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
	const provider = mailbox.slice(at + 1);
	const domain = sql<string>`split_part(lower(${users.email}), '@', 2)`;
	const ownDomain = subdomainOf(mailbox);
	const found = await db
		.select({ id: users.id, email: users.email })
		.from(users)
		.where(
			or(
				and(
					inArray(domain, sameProviderDomains(provider)),
					sql`regexp_replace(split_part(lower(${users.email}), '@', 1), ${`[${tagMarks(provider)}].*$|[._-]`}, '', 'g') = ${mailbox
						.slice(0, at)
						.replace(/\+.*$|[._-]/g, '')}`
				),
				ownDomain ? eq(domain, ownDomain) : undefined
			)
		);
	return found.find((u) => u.id !== exceptUserId && mailboxOf(u.email) === mailbox) ?? null;
}
