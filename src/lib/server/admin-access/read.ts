/**
 * Reading the record of admin access, for the admin page that shows it.
 * What a row is: ./log.ts.
 */

import { and, count, desc, eq, inArray, type SQL } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { admin_access_log, users } from '#lib/server/db/schema.ts';
import { ADMIN_ACCESS_KINDS, type AdminAccessKind } from './log.ts';

export interface AdminAccessFilter {
	kind?: string | null;
	adminUserId?: string | null;
	targetUserId?: string | null;
}

/** Who a row names, as far as the account still exists. */
export interface AccessAccount {
	id: string;
	name: string | null;
	email: string | null;
	/** The account no longer exists. The row keeps an id or an opaque reference. */
	erased: boolean;
}

export type AdminAccessRow = Omit<
	typeof admin_access_log.$inferSelect,
	'admin_user_id' | 'target_user_id'
> & {
	admin: AccessAccount;
	target: AccessAccount | null;
};

export function isAccessKind(value: string | null | undefined): value is AdminAccessKind {
	return (ADMIN_ACCESS_KINDS as readonly string[]).includes(value ?? '');
}

function conditions(filter: AdminAccessFilter): SQL | undefined {
	const parts: SQL[] = [];
	if (isAccessKind(filter.kind)) parts.push(eq(admin_access_log.kind, filter.kind));
	if (filter.adminUserId) parts.push(eq(admin_access_log.admin_user_id, filter.adminUserId));
	if (filter.targetUserId) parts.push(eq(admin_access_log.target_user_id, filter.targetUserId));
	return parts.length > 0 ? and(...parts) : undefined;
}

/**
 * One page of the record, newest first, with the names of the accounts the
 * rows point at. The names are looked up now and are not part of the record:
 * a row holds ids, so that it says nothing about a person once their account
 * is gone.
 */
export async function listAdminAccess(
	filter: AdminAccessFilter,
	page: number,
	perPage: number
): Promise<{ rows: AdminAccessRow[]; total: number }> {
	const where = conditions(filter);
	const [found, [{ total }]] = await Promise.all([
		db
			.select()
			.from(admin_access_log)
			.where(where)
			.orderBy(desc(admin_access_log.created_at), desc(admin_access_log.id))
			.offset((page - 1) * perPage)
			.limit(perPage),
		db.select({ total: count() }).from(admin_access_log).where(where)
	]);

	const ids = [
		...new Set(found.flatMap((r) => [r.admin_user_id, r.target_user_id]).filter((id) => !!id))
	] as string[];
	const known =
		ids.length > 0
			? await db
					.select({ id: users.id, name: users.name, email: users.email })
					.from(users)
					.where(inArray(users.id, ids))
			: [];
	const byId = new Map(known.map((u) => [u.id, u]));
	const account = (id: string): AccessAccount => ({
		id,
		name: byId.get(id)?.name ?? null,
		email: byId.get(id)?.email ?? null,
		// Marked as erased, or an id nothing answers to any more: the account
		// behind an admin's own id is gone the same way, without a mark.
		erased: id.startsWith('erased:') || !byId.has(id)
	});

	return {
		rows: found.map(({ admin_user_id, target_user_id, ...row }) => ({
			...row,
			admin: account(admin_user_id),
			target: target_user_id ? account(target_user_id) : null
		})),
		total
	};
}

/** How many rows there are of each kind, for the page's tabs. */
export async function countAdminAccessByKind(): Promise<Record<AdminAccessKind, number>> {
	const counted = await db
		.select({ kind: admin_access_log.kind, n: count() })
		.from(admin_access_log)
		.groupBy(admin_access_log.kind);
	const byKind = { admin: 0, as_user: 0, staff: 0 };
	for (const row of counted) {
		if (isAccessKind(row.kind)) byKind[row.kind] = row.n;
	}
	return byKind;
}
