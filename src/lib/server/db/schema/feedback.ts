/**
 * User feedback and the replies to it.
 */
import {
	boolean,
	foreignKey,
	index,
	integer,
	pgTable,
	serial,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { files } from './files';
import { users } from './accounts';

export const user_feedback_files = pgTable(
	'user_feedback_files',
	{
		id: serial().primaryKey().notNull(),
		user_feedback_id: integer().notNull(),
		file_id: uuid().notNull()
	},
	(table) => [
		index('user_feedback_files_file_idx').on(table.file_id),
		index('user_feedback_files_feedback_idx').using(
			'btree',
			table.user_feedback_id.asc().nullsLast()
		),
		foreignKey({
			columns: [table.user_feedback_id],
			foreignColumns: [user_feedback.id],
			name: 'user_feedback_files_user_feedback_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade'),
		foreignKey({
			columns: [table.file_id],
			foreignColumns: [files.id],
			name: 'user_feedback_files_directus_files_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade')
	]
);

export const user_feedback = pgTable(
	'user_feedback',
	{
		id: serial().primaryKey().notNull(),
		// The account that wrote it in the app, and the one that may read it
		// there. Null for a ticket that arrived by email: a From line proves
		// nothing, so mail is never shown inside an account (account_user_id
		// says whose address it came from, for the admin only).
		user_id: text(),
		profile_id: integer(),
		category: varchar({ length: 50 }).default('other').notNull(),
		message: text().notNull(),
		page_url: varchar({ length: 1000 }),
		// new | reviewed | waiting | resolved | spam
		status: varchar({ length: 50 }).default('new').notNull(),
		admin_note: text(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow(),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		merged_into_id: integer(),
		// How it reached us: 'app' (the feedback form) or 'email' (support@).
		// See src/lib/server/support/.
		channel: varchar({ length: 20 }).default('app').notNull(),
		subject: varchar({ length: 500 }),
		// Where an email ticket's answers go, and the name the writer gave.
		contact_email: varchar({ length: 320 }),
		contact_name: varchar({ length: 255 }),
		// The account whose address the mail came from, when there is one.
		account_user_id: text(),
		// The secret in support+<token>@, the Reply-To of every answer, which
		// is how a reply finds its ticket.
		reply_token: varchar({ length: 64 }),
		// The last message either way; the list's order and the clock the
		// retention of email tickets runs on.
		last_message_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('user_feedback_channel_idx').using('btree', table.channel.asc().nullsLast()),
		index('user_feedback_contact_email_idx').using('btree', sql`lower(${table.contact_email})`),
		index('user_feedback_account_user_idx').using('btree', table.account_user_id.asc().nullsLast()),
		index('user_feedback_last_message_idx').using('btree', table.last_message_at.asc().nullsLast()),
		unique('user_feedback_reply_token_key').on(table.reply_token),
		foreignKey({
			columns: [table.account_user_id],
			foreignColumns: [users.id],
			name: 'user_feedback_account_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('set null'),
		index('user_feedback_category_idx').using('btree', table.category.asc().nullsLast()),
		index('user_feedback_date_created_idx').using('btree', table.date_created.asc().nullsLast()),
		index('user_feedback_merged_into_idx').using('btree', table.merged_into_id.asc().nullsLast()),
		index('user_feedback_status_idx').using('btree', table.status.asc().nullsLast()),
		index('user_feedback_user_id_idx').using('btree', table.user_id.asc().nullsLast()),
		foreignKey({
			columns: [table.merged_into_id],
			foreignColumns: [table.id],
			name: 'user_feedback_merged_into_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('set null')
	]
);

export const feedback_replies = pgTable(
	'feedback_replies',
	{
		id: serial().primaryKey().notNull(),
		feedback_id: integer().notNull(),
		// Null for a message that came in by email (from_address says who).
		user_id: text(),
		is_admin: boolean().default(false).notNull(),
		message: text().notNull(),
		created_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull(),
		// 'app', or 'email': a message that arrived by mail, or an admin answer
		// that was mailed to the ticket's contact.
		channel: varchar({ length: 20 }).default('app').notNull(),
		from_address: varchar({ length: 320 }),
		// For a mailed answer: sent | failed | skipped, and why it failed.
		email_status: varchar({ length: 20 }),
		email_error: text()
	},
	(table) => [
		index('feedback_replies_feedback_idx').using('btree', table.feedback_id.asc().nullsLast()),
		foreignKey({
			columns: [table.feedback_id],
			foreignColumns: [user_feedback.id],
			name: 'feedback_replies_feedback_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade')
	]
);

export const user_feedback_subscribers = pgTable(
	'user_feedback_subscribers',
	{
		id: serial().primaryKey().notNull(),
		feedback_id: integer().notNull(),
		user_id: text().notNull(),
		subscribed_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.default(sql`CURRENT_TIMESTAMP`)
			.notNull()
	},
	(table) => [
		uniqueIndex('user_feedback_subscribers_unique').using(
			'btree',
			table.feedback_id.asc().nullsLast(),
			table.user_id.asc().nullsLast()
		),
		index('user_feedback_subscribers_user_idx').using('btree', table.user_id.asc().nullsLast()),
		foreignKey({
			columns: [table.feedback_id],
			foreignColumns: [user_feedback.id],
			name: 'user_feedback_subscribers_feedback_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade')
	]
);

export type UserFeedbackFiles = typeof user_feedback_files.$inferSelect;

export type UserFeedback = typeof user_feedback.$inferSelect;

export type FeedbackReplies = typeof feedback_replies.$inferSelect;

export type UserFeedbackSubscribers = typeof user_feedback_subscribers.$inferSelect;
