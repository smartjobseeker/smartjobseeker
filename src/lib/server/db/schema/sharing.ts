/**
 * What one user lets another use: credentials, devices and demo links.
 */
import {
	foreignKey,
	index,
	integer,
	pgTable,
	serial,
	text,
	timestamp,
	uniqueIndex,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users, api_keys } from './accounts';
import { platform_credentials, search_task_runs } from './scraping';

/**
 * Cross-user credential sharing. Owner = platform_credentials.user_id;
 * `shared_with` = the user the credential is shared with. Intra-user
 * "sharing" doesn't need a row here — credentials are user-scoped, so all
 * of an owner's profiles see them directly.
 */
export const credential_shares = pgTable(
	'credential_shares',
	{
		id: serial().primaryKey().notNull(),
		platform_credential_id: integer().notNull(),
		shared_with: text().notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).default(
			sql`CURRENT_TIMESTAMP`
		)
	},
	(table) => [
		uniqueIndex('credential_shares_credential_user_unique').using(
			'btree',
			table.platform_credential_id.asc().nullsLast(),
			table.shared_with.asc().nullsLast()
		),
		index('idx_credential_shares_shared_with').using('btree', table.shared_with.asc().nullsLast()),
		foreignKey({
			columns: [table.shared_with],
			foreignColumns: [users.id],
			name: 'credential_shares_shared_with_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.platform_credential_id],
			foreignColumns: [platform_credentials.id],
			name: 'credential_shares_platform_credential_id_fkey'
		}).onDelete('cascade')
	]
);

export const device_shares = pgTable(
	'device_shares',
	{
		id: serial().primaryKey().notNull(),
		api_key_id: integer().notNull(),
		shared_with: text().notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).default(
			sql`CURRENT_TIMESTAMP`
		)
	},
	(table) => [
		uniqueIndex('device_shares_key_user_unique').using(
			'btree',
			table.api_key_id.asc().nullsLast(),
			table.shared_with.asc().nullsLast()
		),
		index('idx_device_shares_shared_with').using('btree', table.shared_with.asc().nullsLast()),
		foreignKey({
			columns: [table.shared_with],
			foreignColumns: [users.id],
			name: 'device_shares_shared_with_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.api_key_id],
			foreignColumns: [api_keys.id],
			name: 'device_shares_api_key_id_fkey'
		}).onDelete('cascade')
	]
);

/**
 * The runs a device was given in the last day, for its limits
 * (device-rate-budget.ts). A row of its own beside the run's, because the run
 * goes with its task: counted from those, a person a device is shared with got
 * their runs back by deleting the task (SEC-074). `run_id` is null from then on.
 */
export const device_runs = pgTable(
	'device_runs',
	{
		id: serial().primaryKey().notNull(),
		api_key_id: integer().notNull(),
		// Whose task it was. Null for a profile without an account.
		user_id: text(),
		run_id: integer(),
		// As the run's own: the moment it is planned for, when it waits its turn.
		started_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).notNull()
	},
	(table) => [
		index('device_runs_api_key_id_started_at_idx').on(table.api_key_id, table.started_at),
		index('device_runs_run_id_idx').on(table.run_id),
		index('device_runs_user_id_idx').on(table.user_id),
		foreignKey({
			columns: [table.api_key_id],
			foreignColumns: [api_keys.id],
			name: 'device_runs_api_key_id_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'device_runs_user_id_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.run_id],
			foreignColumns: [search_task_runs.id],
			name: 'device_runs_run_id_fkey'
		}).onDelete('set null')
	]
);

// A shareable demo invite link. One link → one ephemeral demo user, minted on
// first open and resumed on later opens until expiry. The link grants access to
// the creator's devices (demo_link_devices) so scraping works out of the box.
export const demo_links = pgTable(
	'demo_links',
	{
		id: serial().primaryKey().notNull(),
		// Opaque token in the public URL (/demo/<token>).
		token: varchar({ length: 255 }).notNull(),
		// Admin who created the link (and whose devices it shares).
		created_by: text().notNull(),
		// TTL chosen at creation; expires_at is stamped from creation so an unopened
		// link doesn't live forever.
		ttl_seconds: integer().notNull(),
		expires_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).notNull(),
		// Per-link scrape-run ceiling; null = no extra cap beyond the plan/device limits.
		max_runs: integer(),
		// Import runs the demo has started, counted here and not from
		// search_task_runs: deleting a search deletes its runs, and gave them back.
		runs_used: integer().default(0).notNull(),
		// active | revoked | expired
		status: varchar({ length: 20 }).default('active').notNull(),
		// The demo user minted for this link; null until first open.
		demo_user_id: text(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).default(
			sql`CURRENT_TIMESTAMP`
		)
	},
	(table) => [
		uniqueIndex('demo_links_token_unique').using('btree', table.token.asc().nullsLast()),
		index('idx_demo_links_created_by').using('btree', table.created_by.asc().nullsLast()),
		index('idx_demo_links_demo_user').using('btree', table.demo_user_id.asc().nullsLast()),
		foreignKey({
			columns: [table.created_by],
			foreignColumns: [users.id],
			name: 'demo_links_created_by_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.demo_user_id],
			foreignColumns: [users.id],
			name: 'demo_links_demo_user_id_fkey'
		}).onDelete('set null')
	]
);

// Which of the creator's devices a demo link grants. On first open, each row
// becomes a device_shares grant for the minted demo user.
export const demo_link_devices = pgTable(
	'demo_link_devices',
	{
		id: serial().primaryKey().notNull(),
		demo_link_id: integer().notNull(),
		api_key_id: integer().notNull()
	},
	(table) => [
		uniqueIndex('demo_link_devices_link_key_unique').using(
			'btree',
			table.demo_link_id.asc().nullsLast(),
			table.api_key_id.asc().nullsLast()
		),
		foreignKey({
			columns: [table.demo_link_id],
			foreignColumns: [demo_links.id],
			name: 'demo_link_devices_demo_link_id_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.api_key_id],
			foreignColumns: [api_keys.id],
			name: 'demo_link_devices_api_key_id_fkey'
		}).onDelete('cascade')
	]
);

export type DeviceShares = typeof device_shares.$inferSelect;

export type DemoLinks = typeof demo_links.$inferSelect;

export type DemoLinkDevices = typeof demo_link_devices.$inferSelect;
