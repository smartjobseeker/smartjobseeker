/**
 * Tests for the demo sweep, specifically the half that stops an expired demo
 * costing money rather than the half that stops it being reachable.
 *
 * Cutting access and cutting spend are separate things here: the matcher works
 * off profiles, so for a while a demo nobody could log into went on being
 * scored against every new job. What stops that is the de-approval, which
 * `account/spend-eligibility.ts` reads. The assertions below are on rendered
 * SQL, like provision.test.ts, so they pin what would actually be sent, above
 * all the `is_demo` guard, since the failure mode of getting that wrong is
 * switching a real account off.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { PgDialect, QueryBuilder } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

const { mockFindMany, endDeviceTurn } = vi.hoisted(() => ({
	mockFindMany: vi.fn(),
	endDeviceTurn: vi.fn()
}));

vi.mock('#lib/server/tunnel-control.ts', () => ({ endDeviceTurn }));

/** Every update issued, as (table name, values, rendered where). */
const updates: { table: string; values: Record<string, unknown>; where: string }[] = [];
let updateRowCount = 0;

vi.mock('#lib/server/db/index.ts', async () => {
	const { getTableName } = await import('drizzle-orm');
	const qb = new QueryBuilder();
	return {
		dbDirect: {
			query: { demo_links: { findMany: mockFindMany } },
			// Deletes are the access half and already covered by the link flip;
			// swallowed, but for the shares that went, whose turns end.
			delete: () => ({
				where: () =>
					Object.assign(Promise.resolve({ rowCount: 0 }), {
						returning: async () => [{ apiKeyId: 12, userId: 'demo-user-1' }]
					})
			}),
			// Real query builder, so `inArray(col, <subquery>)` renders as it would
			// in production instead of against a hand-made stand-in.
			select: (cols: Record<string, unknown>) => qb.select(cols as never),
			update: (table: never) => ({
				set: (values: Record<string, unknown>) => ({
					where: async (where: SQL) => {
						updates.push({
							table: getTableName(table),
							values,
							where: new PgDialect().sqlToQuery(where).sql
						});
						return { rowCount: updateRowCount };
					}
				})
			})
		}
	};
});

import { cleanupExpiredDemoLinks } from '../cleanup';

const STALE_LINK = {
	id: 4,
	status: 'active',
	demo_user_id: 'demo-user-1',
	expires_at: new Date('2026-07-27')
};

describe('cleanupExpiredDemoLinks', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		updates.length = 0;
		updateRowCount = 1;
	});

	it('de-approves the demo account, which is what stops the spend', async () => {
		mockFindMany.mockResolvedValue([STALE_LINK]);

		const result = await cleanupExpiredDemoLinks();

		const deapprove = updates.find((u) => u.table === 'users');
		expect(deapprove?.values).toEqual({ is_approved: false });
		// Only a demo account: a real one is never switched off by a demo sweep.
		expect(deapprove?.where).toContain('"is_demo"');
		expect(result.usersDeactivated).toBe(1);
		// The match settings are left as they are.
		expect(updates.find((u) => u.table === 'match_config')).toBeUndefined();
	});

	it('cuts the demo off the devices it was shown', async () => {
		mockFindMany.mockResolvedValue([STALE_LINK]);
		await cleanupExpiredDemoLinks();
		expect(endDeviceTurn).toHaveBeenCalledWith(12, 'demo-user-1');
	});

	// A key authenticates on its own token, so dropping the sessions and
	// de-approving the account left a demo's keys to be dealt with one by one.
	it('revokes the device and connected-app keys the demo account made', async () => {
		mockFindMany.mockResolvedValue([STALE_LINK]);

		await cleanupExpiredDemoLinks();

		for (const table of ['api_keys', 'mcp_keys']) {
			const revoke = updates.find((u) => u.table === table);
			expect(revoke?.values).toEqual({ revoked: true });
			// Only a demo account's: the same guard the de-approval carries.
			expect(revoke?.where).toContain('"is_demo"');
		}
	});

	it('does nothing when no link is stale', async () => {
		mockFindMany.mockResolvedValue([]);

		const result = await cleanupExpiredDemoLinks();

		expect(updates).toHaveLength(0);
		expect(result).toEqual({ linksExpired: 0, usersDeactivated: 0 });
	});
});
