/**
 * Users and how they sign in, what staff did to an account, and what users agreed to.
 */
import {
	boolean,
	foreignKey,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	serial,
	text,
	timestamp,
	uniqueIndex,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const Role = pgEnum('Role', ['USER', 'ADMIN', 'SUPER_ADMIN']);

export const sessions = pgTable(
	'sessions',
	{
		id: text().primaryKey().notNull(),
		userId: text().notNull(),
		token: varchar({ length: 255 }).notNull(),
		expiresAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).notNull(),
		ipAddress: varchar({ length: 255 }),
		userAgent: text(),
		createdAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		updatedAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		uniqueIndex('session_token_unique').using('btree', table.token.asc().nullsLast()),
		foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: 'session_userid_foreign'
		}).onDelete('cascade')
	]
);

export const verifications = pgTable('verifications', {
	id: text().primaryKey().notNull(),
	identifier: varchar({ length: 255 }).notNull(),
	// `text`, not the varchar(255) better-auth's scaffold ships: this column
	// carries JSON payloads for both invite flavours (admin invites now include
	// plan + device grants), and a 255-char ceiling turns a long name into a
	// failed insert at invite time. See auth/invite-grants.ts.
	value: text().notNull(),
	expiresAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).notNull(),
	createdAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	updatedAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
});

export const users = pgTable('users', {
	id: text().primaryKey().notNull(),
	email: varchar({ length: 255 }).notNull(),
	emailVerified: boolean().default(false),
	name: varchar({ length: 255 }),
	image: varchar({ length: 255 }),
	createdAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	updatedAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	is_admin: boolean().default(false).notNull(),
	is_staff: boolean().default(false).notNull(),
	is_approved: boolean().default(false).notNull(),
	// Ephemeral account minted by a demo invite link (see demo_links). Gates
	// destructive device/account controls and is excluded from real-user metrics.
	is_demo: boolean().default(false).notNull(),
	// The curated source account whose profile is cloned into each demo user.
	// Never a real login; excluded from user lists. Authored on dev, shipped as a
	// fixture (demo:export-template / demo:seed-template).
	is_demo_template: boolean().default(false).notNull(),
	timezone: varchar({ length: 100 }),
	time_format: varchar('time_format', { length: 10 }),
	// Set when the account holder asks to be deleted. Access is revoked the
	// moment this is stamped; the row itself survives a 30-day grace window so
	// a mistake (or a compromised session making the request) is recoverable,
	// and so erasure completes at the same time the nightly backups holding the
	// data roll off. The reaper in $lib/server/account/delete is what finally
	// removes the row. Null means no pending deletion — an account that was
	// restored is indistinguishable from one that never asked, deliberately.
	deletion_requested_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	// An admin has shut the account out without deleting it (abuse, a payment
	// dispute, a compromised login). Set and cleared by
	// $lib/server/account/suspend; the auth gates refuse it the way they refuse
	// a pending deletion, and the reason is what the account holder is shown.
	suspended_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	suspended_reason: text(),
	// The terms the account holder last agreed to, and when. Set at signup by
	// the user-create hook in auth/better-auth.ts; `legal_acceptances` keeps
	// every acceptance, this is only the latest. Null on accounts that predate
	// it and on in-process ones (invites, demo users). See $lib/legal.
	terms_accepted_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	terms_version: varchar({ length: 32 }),
	// When the person last used SJS: a signed-in request or an MCP call, stamped
	// at most once an hour by $lib/server/account/last-seen. Matching and
	// scheduled searches stop for an account nobody has used for a month and
	// start again on the next visit (the idle rule in account/spend-eligibility).
	// Null means never stamped; the rule then measures from `createdAt`.
	last_seen_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	// When the account got its first batch of jobs (job/first-picks). A free
	// account gets one, whatever profiles it makes or deletes after it.
	first_picks_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	// When the person agreed to have their visits linked to their account in
	// our own analytics (Umami's identify call in the root layout). Null means
	// no consent, which is the default: without it the visits are anonymous
	// statistics and nothing ties them to a person. Set and cleared from
	// /settings/legal; the link itself is removed from Umami after 30 days
	// (sjs-ops umami/prune.sh), so withdrawing is also forgetting.
	analytics_consented_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	// Two-step sign-in is on: after the password, signing in asks for a code
	// from the account's authenticator app (`two_factors` holds the secret).
	// Written by better-auth's two-factor plugin, hence its spelling. An admin
	// or staff flag counts only on an account that has it on
	// ($lib/server/auth/second-factor).
	twoFactorEnabled: boolean().default(false)
});

/**
 * One row per erased account — the proof the erasure happened, kept once the
 * thing it describes is gone.
 *
 * It deliberately carries **no** identifying field: `account_ref` is a SHA-256
 * of the deleted user id, which answers "was this account deleted, and when"
 * for anyone who already knows the id, and answers nothing at all to anyone
 * who doesn't. Keeping the email here would recreate the record we just
 * promised to destroy.
 *
 * The counts are what the reap actually did rather than what it intended. If
 * `unlink_failures` is non-zero, bytes survived the request and somebody has to
 * go and look.
 */
export const account_deletions = pgTable(
	'account_deletions',
	{
		id: serial().primaryKey().notNull(),
		account_ref: varchar({ length: 64 }).notNull(),
		requested_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).notNull(),
		completed_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.defaultNow()
			.notNull(),
		// `user` = they asked; `admin` = staff erased it on their behalf;
		// `unconfirmed` = its address was never confirmed (account/unconfirmed.ts).
		requested_by: varchar({ length: 16 }).default('user').notNull(),
		profiles_deleted: integer().default(0).notNull(),
		files_deleted: integer().default(0).notNull(),
		blobs_unlinked: integer().default(0).notNull(),
		unlink_failures: integer().default(0).notNull()
	},
	(table) => [uniqueIndex('account_deletions_ref_unique').on(table.account_ref)]
);

/**
 * What an admin opened, and what staff rights were used for outside the admin
 * pages: one row per request, written before the request is answered.
 *
 * An admin can open any account as its user, read stored mail and AI answers
 * and download any file, and until this table nothing said that it had
 * happened. $lib/server/admin/access-log writes it and says what a row is.
 *
 * Append-only: no code changes a row, and the only delete is the prune that
 * ends the window (`SJS_ADMIN_ACCESS_LOG_DAYS`, a year unless set).
 *
 * Neither account column is a foreign key, because the record has to outlive
 * the accounts it names. An erasure replaces the id of the account that was
 * looked at with the same opaque reference `account_deletions` keeps
 * (`erased:<sha256>`), so the row still says that an account was opened and
 * no longer says whose. The id of the account whose rights were used is
 * never replaced.
 */
export const admin_access_log = pgTable(
	'admin_access_log',
	{
		id: serial().primaryKey().notNull(),
		created_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.defaultNow()
			.notNull(),
		// `admin` | `as_user` | `staff`; see ADMIN_ACCESS_KINDS.
		kind: varchar({ length: 16 }).notNull(),
		// The signed-in account whose rights were used.
		admin_user_id: text().notNull(),
		// The account whose data the request was about, where the request names
		// one: the account opened as its user, or the user an admin page is for.
		target_user_id: text(),
		method: varchar({ length: 8 }).notNull(),
		// The route that ran (`/(app)/admin/users/[id]`), and the path as sent.
		route: text(),
		path: text().notNull(),
		// The query string with only the values that name a record or a filter
		// kept; anything typed into a search box is left out.
		query: text(),
		// The form action a POST named (`impersonate`, `suspend_account`).
		action: varchar({ length: 64 }),
		// What was opened, when a handler says so itself: `job:123`.
		subject: varchar({ length: 64 }),
		ip_address: varchar({ length: 64 }),
		user_agent: varchar({ length: 255 })
	},
	(table) => [
		index('admin_access_log_created_idx').on(table.created_at),
		index('admin_access_log_target_idx').on(table.target_user_id, table.created_at),
		index('admin_access_log_admin_idx').on(table.admin_user_id, table.created_at)
	]
);

/**
 * Every time someone agreed to a legal text: the terms at signup, and the
 * waiver of the 14-day withdrawal right before a purchase starts the service.
 *
 * Append-only. "Which version did they agree to, and when" is the question a
 * dispute asks, so a later acceptance adds a row rather than overwriting one.
 * `detail` holds what the acceptance was for (the price, the plan change)
 * where the document alone does not say. Goes with the account on erasure.
 */
export const legal_acceptances = pgTable(
	'legal_acceptances',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		// `terms` | `withdrawal_waiver` | `special_categories`; see
		// $lib/server/legal. A special-category row with `detail.withdrawn` is
		// the consent taken back.
		document: varchar({ length: 32 }).notNull(),
		version: varchar({ length: 32 }).notNull(),
		accepted_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.defaultNow()
			.notNull(),
		detail: jsonb()
	},
	(table) => [
		index('legal_acceptances_user_idx').on(table.user_id),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'legal_acceptances_user_foreign'
		}).onDelete('cascade')
	]
);

/**
 * The second step of signing in, for an account that has turned it on: the
 * secret its authenticator app counts from, and the backup codes for when the
 * app is gone. One row per account.
 *
 * better-auth's two-factor plugin owns this table and its column names. Both
 * `secret` and `backupCodes` are encrypted with the instance's auth secret
 * (`SJS_AUTH_SECRET`), so a copy of the database alone does not hand out
 * working codes, and so a change of that secret makes every row here
 * unreadable: see `scripts/reset-two-factor.ts`.
 *
 * `verified` is false between asking for a secret and proving the app shows
 * the right code; the account only counts as protected once it is true. The
 * last two columns are the plugin's own lockout, ten wrong codes in a row.
 */
export const two_factors = pgTable(
	'two_factors',
	{
		id: text().primaryKey().notNull(),
		userId: text().notNull(),
		secret: text().notNull(),
		backupCodes: text().notNull(),
		verified: boolean().default(true),
		failedVerificationCount: integer().default(0),
		lockedUntil: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		uniqueIndex('two_factors_user_unique').on(table.userId),
		foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: 'two_factors_userid_foreign'
		}).onDelete('cascade')
	]
);

export const accounts = pgTable(
	'accounts',
	{
		id: text().primaryKey().notNull(),
		userId: text().notNull(),
		accountId: varchar({ length: 255 }).notNull(),
		providerId: varchar({ length: 255 }).notNull(),
		accessToken: text(),
		refreshToken: text(),
		accessTokenExpiresAt: timestamp({
			precision: 6,
			withTimezone: true,
			mode: 'date'
		}),
		refreshTokenExpiresAt: timestamp({
			precision: 6,
			withTimezone: true,
			mode: 'date'
		}),
		scope: varchar({ length: 255 }),
		idToken: text(),
		password: varchar({ length: 255 }),
		createdAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		updatedAt: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: 'account_userid_foreign'
		}).onDelete('cascade')
	]
);

/**
 * API keys identify a physical device (the user's machine running the
 * desktop tunnel client). Owned by the user, not any one profile — the
 * device is the same machine regardless of which profile is active. The
 * tunnel server registers each connection under the owning user_id so
 * every profile of that user sees the device as online.
 */
export const api_keys = pgTable(
	'api_keys',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		name: varchar({ length: 255 }).notNull(),
		key_hash: varchar({ length: 64 }).notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).default(
			sql`CURRENT_TIMESTAMP`
		),
		expires_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		last_used: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		revoked: boolean().default(false).notNull(),
		/**
		 * Set on a device a connected app set up, until its owner confirms it on
		 * My Devices. Such a key is `revoked` as well, so everything that turns
		 * a revoked device away turns this one away too: this column only says
		 * why, and lets the page ask.
		 */
		awaits_confirmation: boolean().default(false).notNull(),
		/**
		 * The key itself, AES-256-GCM encrypted (see auth/crypto.ts).
		 *
		 * Stored at all — unlike a password — because this is a DEVICE key: it gets
		 * pasted into a long-lived tunnel-client config on a NAS or desktop, and the
		 * owner has to be able to read it back rather than reconfigure the device
		 * every time they lose it. It used to be stored as plaintext beside its own
		 * sha256, which made the hash decorative: anyone who could read the table had
		 * working credentials, and this project has already had to rewrite git
		 * history once to purge real-data database dumps.
		 *
		 * `text`, not the varchar(100) it replaces — the ciphertext is 128 base64
		 * chars for a 68-char key, and a wrapped secret has no natural width.
		 */
		key_encrypted: text()
	},
	(table) => [
		uniqueIndex('api_keys_key_hash_key').using('btree', table.key_hash.asc().nullsLast()),
		index('idx_api_keys_user').using('btree', table.user_id.asc().nullsLast()),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'api_keys_user_foreign'
		}).onDelete('cascade')
	]
);

export const notifications = pgTable(
	'notifications',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		type: varchar({ length: 50 }).notNull(),
		title: varchar({ length: 200 }).notNull(),
		message: text(),
		link: varchar({ length: 500 }),
		read_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		created_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		index('notifications_user_unread_idx').using(
			'btree',
			table.user_id.asc().nullsLast(),
			table.read_at.asc().nullsLast()
		)
	]
);

export type Sessions = typeof sessions.$inferSelect;

export type Verifications = typeof verifications.$inferSelect;

export type Users = typeof users.$inferSelect;

export type Accounts = typeof accounts.$inferSelect;

export type ApiKeys = typeof api_keys.$inferSelect;

export type Notifications = typeof notifications.$inferSelect;
