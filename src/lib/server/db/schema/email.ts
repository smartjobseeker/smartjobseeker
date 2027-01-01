/**
 * Mail in and out.
 */
import {
	boolean,
	foreignKey,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	serial,
	text,
	timestamp,
	uniqueIndex,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './accounts';
import { profiles } from './profile';
import { search_task_runs } from './scraping';

export const verification_email_addresses = pgTable(
	'verification_email_addresses',
	{
		id: serial().primaryKey().notNull(),
		profile_id: integer().notNull(),
		email_token: varchar({ length: 64 }).notNull(),
		full_address: varchar({ length: 255 }).notNull(),
		is_active: boolean().default(true).notNull(),
		created_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		last_used_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		uniqueIndex('verification_email_addresses_email_token_key').using(
			'btree',
			table.email_token.asc().nullsLast()
		),
		uniqueIndex('verification_email_addresses_profile_id_key').using(
			'btree',
			table.profile_id.asc().nullsLast()
		),
		foreignKey({
			columns: [table.profile_id],
			foreignColumns: [profiles.id],
			name: 'verification_email_addresses_profile_id_fkey'
		}).onDelete('cascade')
	]
);

export const inbound_emails = pgTable(
	'inbound_emails',
	{
		id: serial().primaryKey().notNull(),
		verification_address_id: integer(),
		run_id: integer(),
		from_address: varchar({ length: 255 }).notNull(),
		subject: varchar({ length: 500 }),
		body_text: text(),
		body_html: text(),
		extracted_code: varchar({ length: 50 }),
		extracted_link: varchar({ length: 2000 }),
		status: varchar({ length: 20 }).default('received').notNull(),
		received_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		applied_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		recipient: varchar({ length: 255 }).notNull(),
		handler: varchar({ length: 50 })
	},
	(table) => [
		index('idx_inbound_emails_address').using(
			'btree',
			table.verification_address_id.asc().nullsLast()
		),
		index('idx_inbound_emails_handler').using('btree', table.handler.asc().nullsLast()),
		index('idx_inbound_emails_received').using('btree', table.received_at.asc().nullsLast()),
		index('idx_inbound_emails_run').using('btree', table.run_id.asc().nullsLast()),
		index('idx_inbound_emails_status').using('btree', table.status.asc().nullsLast()),
		foreignKey({
			columns: [table.verification_address_id],
			foreignColumns: [verification_email_addresses.id],
			name: 'inbound_emails_address_fkey'
		}).onDelete('set null'),
		foreignKey({
			columns: [table.run_id],
			foreignColumns: [search_task_runs.id],
			name: 'inbound_emails_run_fkey'
		}).onDelete('set null')
	]
);

export const sent_emails = pgTable(
	'sent_emails',
	{
		id: serial().primaryKey().notNull(),
		to: varchar({ length: 255 }).notNull(),
		subject: varchar({ length: 500 }).notNull(),
		html: text().notNull(),
		type: varchar({ length: 50 }).notNull(),
		status: varchar({ length: 20 }).default('sent').notNull(),
		error: text(),
		sent_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		user_id: text(),
		metadata: jsonb()
	},
	(table) => [
		index('idx_sent_emails_type').using('btree', table.type.asc().nullsLast()),
		index('idx_sent_emails_status').using('btree', table.status.asc().nullsLast()),
		index('idx_sent_emails_sent_at').using('btree', table.sent_at.asc().nullsLast()),
		index('idx_sent_emails_user').using('btree', table.user_id.asc().nullsLast())
	]
);

/**
 * What an admin did with a prepared message to everyone (`legal/notices.ts`,
 * which reads the message itself from the deployment's files). No row: nobody
 * has touched it yet.
 */
export const service_notices = pgTable('service_notices', {
	/** The name of its directory. */
	key: varchar({ length: 100 }).primaryKey().notNull(),
	// The text as the admin left it. Fixed once it is approved.
	subject: varchar({ length: 200 }).notNull(),
	text: text().notNull(),
	app_title: varchar({ length: 200 }).notNull(),
	app_message: text().notNull(),
	date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
		.default(sql`CURRENT_TIMESTAMP`)
		.notNull(),
	approved_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	approved_by: text(),
	/** When what waited for the message was switched on. */
	live_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
	live_by: text()
});

/**
 * Who a message to everyone reached. Not read from `sent_emails`, which forgets
 * after 30 days: a later run would mail everybody again.
 */
export const service_notice_deliveries = pgTable(
	'service_notice_deliveries',
	{
		notice_key: varchar({ length: 100 }).notNull(),
		user_id: text().notNull(),
		/** Set while a mail is on its way, so two runs don't both send it. */
		claimed_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		mailed_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		notified_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		error: text()
	},
	(table) => [
		primaryKey({
			columns: [table.notice_key, table.user_id],
			name: 'service_notice_deliveries_pkey'
		}),
		index('idx_service_notice_deliveries_user').using('btree', table.user_id.asc().nullsLast()),
		foreignKey({
			columns: [table.notice_key],
			foreignColumns: [service_notices.key],
			name: 'service_notice_deliveries_notice_fkey'
		}).onDelete('cascade'),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'service_notice_deliveries_user_fkey'
		}).onDelete('cascade')
	]
);

export type VerificationEmailAddresses = typeof verification_email_addresses.$inferSelect;

export type InboundEmails = typeof inbound_emails.$inferSelect;

export type SentEmails = typeof sent_emails.$inferSelect;

export type ServiceNotices = typeof service_notices.$inferSelect;

export type ServiceNoticeDeliveries = typeof service_notice_deliveries.$inferSelect;
