/**
 * The record of admin access, to read.
 *
 * There is nothing to do on this page and that is deliberate: no row can be
 * changed or removed from here, and nothing else in the app removes one
 * except the prune that ends the window ($lib/server/admin-access).
 */

import type { PageServerLoad } from './$types';
import { adminLoad } from '#lib/server/auth/guards.ts';
import { describeAccess } from '#lib/server/admin-access/describe.ts';
import {
	countAdminAccessByKind,
	isAccessKind,
	listAdminAccess
} from '#lib/server/admin-access/read.ts';
import { adminAccessRetentionDays } from '#lib/server/admin-access/retention.ts';

const PER_PAGE = 50;

export const load: PageServerLoad = adminLoad(async ({ url }) => {
	const kind = url.searchParams.get('kind');
	const filter = {
		kind: isAccessKind(kind) ? kind : null,
		adminUserId: url.searchParams.get('admin'),
		targetUserId: url.searchParams.get('target')
	};
	const page = Math.max(1, parseInt(url.searchParams.get('page') || '1') || 1);

	const [{ rows, total }, kindCounts] = await Promise.all([
		listAdminAccess(filter, page, PER_PAGE),
		countAdminAccessByKind()
	]);

	return {
		rows: rows.map((row) => ({ ...row, what: describeAccess(row) })),
		total,
		page,
		totalPages: Math.max(1, Math.ceil(total / PER_PAGE)),
		filter,
		kindCounts,
		retentionDays: adminAccessRetentionDays()
	};
});
