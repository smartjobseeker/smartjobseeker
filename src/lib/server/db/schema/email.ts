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
	serial,
	text,
	timestamp,
	uniqueIndex,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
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

export type VerificationEmailAddresses = typeof verification_email_addresses.$inferSelect;

export type InboundEmails = typeof inbound_emails.$inferSelect;

export type SentEmails = typeof sent_emails.$inferSelect;
