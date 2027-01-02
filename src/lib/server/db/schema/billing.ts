/**
 * Subscriptions, credits and usage.
 */
import {
	boolean,
	check,
	foreignKey,
	index,
	integer,
	jsonb,
	pgTable,
	serial,
	text,
	timestamp,
	unique,
	uniqueIndex,
	varchar
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './accounts';
import { credits } from './column-types';

export const billing_customers = pgTable(
	'billing_customers',
	{
		id: serial().primaryKey().notNull(),
		// Nulled rather than deleted when the account is erased: a payment record
		// has a statutory retention of its own (7 years in NL) that outlives the
		// holder's right to erasure. `deleted_account_ref` keeps the row
		// reconcilable against account_deletions without naming anyone.
		user_id: text(),
		deleted_account_ref: varchar({ length: 64 }),
		stripe_customer_id: varchar({ length: 255 }).notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow()
	},
	(table) => [
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'billing_customers_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('set null'),
		unique('billing_customers_user_id_key').on(table.user_id),
		unique('billing_customers_stripe_customer_id_key').on(table.stripe_customer_id)
	]
);

export const subscriptions = pgTable(
	'subscriptions',
	{
		id: serial().primaryKey().notNull(),
		// Nulled rather than deleted when the account is erased: a payment record
		// has a statutory retention of its own (7 years in NL) that outlives the
		// holder's right to erasure. `deleted_account_ref` keeps the row
		// reconcilable against account_deletions without naming anyone.
		user_id: text(),
		deleted_account_ref: varchar({ length: 64 }),
		// What the plan was paid with: `sub_…` is a Stripe subscription, which
		// renews; `pass_<payment intent>` was paid once, for a fixed time; any other
		// is a grant (an admin's, a demo's), which nobody paid for.
		stripe_subscription_id: varchar({ length: 255 }).notNull(),
		stripe_price_id: varchar({ length: 255 }).notNull(),
		plan: varchar({ length: 50 }).notNull(),
		// Stripe's own word for a subscription. A pass is `active`, `canceled` once
		// it has ended, or `reversed` while its payment is refunded or disputed.
		status: varchar({ length: 50 }).default('active').notNull(),
		// A pass bought while another plan still runs starts when that one ends, so
		// this can lie ahead.
		current_period_start: timestamp({
			precision: 6,
			withTimezone: true,
			mode: 'date'
		}).notNull(),
		current_period_end: timestamp({
			precision: 6,
			withTimezone: true,
			mode: 'date'
		}).notNull(),
		cancel_at_period_end: boolean().default(false).notNull(),
		// A downgrade takes effect at the next renewal: Stripe gets the lower
		// price at once (so that is what it bills next), and these keep the plan
		// the current period was paid for until that period ends. Stripe knows
		// nothing of them, so the sync from Stripe never writes them.
		kept_plan: varchar({ length: 50 }),
		kept_plan_until: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		// An upgrade made while a downgrade waits takes the downgrade off first.
		// While that upgrade's payment is still open these remember it: the lower
		// plan it was going to, and the plan the period was paid for. If the
		// payment is left, Stripe drops the upgrade and the downgrade is put back.
		held_downgrade_plan: varchar({ length: 50 }),
		held_downgrade_from: varchar({ length: 50 }),
		// The `current_period_end` the last reminder was about: the next payment of
		// a subscription, or the end of a pass. One mail for each.
		reminded_for: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow(),
		date_updated: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('subscriptions_status_idx').using('btree', table.status.asc().nullsLast()),
		index('subscriptions_user_id_idx').using('btree', table.user_id.asc().nullsLast()),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'subscriptions_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('set null'),
		unique('subscriptions_stripe_subscription_id_key').on(table.stripe_subscription_id)
	]
);

export const credit_purchases = pgTable(
	'credit_purchases',
	{
		id: serial().primaryKey().notNull(),
		// Nulled rather than deleted when the account is erased: a payment record
		// has a statutory retention of its own (7 years in NL) that outlives the
		// holder's right to erasure. `deleted_account_ref` keeps the row
		// reconcilable against account_deletions without naming anyone.
		user_id: text(),
		deleted_account_ref: varchar({ length: 64 }),
		stripe_payment_intent_id: varchar({ length: 255 }),
		pack_type: varchar({ length: 50 }).notNull(),
		amount_cents: integer().notNull(),
		// The credits this payment put in the wallet. Null on the few rows from
		// before 0115 whose grant left no trace to backfill from.
		credits: credits(),
		// How much of the payment Stripe has since taken back (refunds plus
		// disputes that are open or lost), as last read from Stripe, and the
		// credits removed from the wallet for it. The second can be less than
		// the first is worth: credits already spent are not chased.
		refunded_cents: integer().default(0).notNull(),
		credits_reversed: credits().default(0).notNull(),
		// Same key as credit_balances.period.
		period: varchar({ length: 10 }).notNull(),
		date_created: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow()
	},
	(table) => [
		index('credit_purchases_user_id_idx').using('btree', table.user_id.asc().nullsLast()),
		// One row per Stripe payment: the webhook inserts here before crediting,
		// and a redelivered checkout.session.completed hits the conflict instead
		// of crediting the pack twice (it did, measured on the dev sandbox
		// 2026-11-12).
		uniqueIndex('credit_purchases_stripe_payment_intent_id_key').on(table.stripe_payment_intent_id),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'credit_purchases_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('set null')
	]
);

// A buyer's statement that they withdraw from a purchase inside the 14 days
// EU consumer law gives them, made with the withdrawal button on the billing
// page, and what was done about it. Only plans can be withdrawn from this way.
export const purchase_withdrawals = pgTable(
	'purchase_withdrawals',
	{
		id: serial().primaryKey().notNull(),
		// Nulled rather than deleted when the account is erased, like the other
		// payment records: the refund it led to has a statutory retention of its
		// own. The name and address below are blanked at that point.
		user_id: text(),
		deleted_account_ref: varchar({ length: 64 }),
		stripe_subscription_id: varchar({ length: 255 }).notNull(),
		plan: varchar({ length: 50 }).notNull(),
		purchased_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).notNull(),
		// The statement as the buyer confirmed it: their name, and the address
		// the acknowledgement went to.
		name: varchar({ length: 255 }),
		email: varchar({ length: 255 }),
		submitted_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
			.defaultNow()
			.notNull(),
		// When the acknowledgement mail went out; null while it has not.
		acknowledged_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		// When the subscription was ended in Stripe; null while that is still owed.
		subscription_ended_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		// What is owed back, per payment: [{ paymentIntent, invoice, amount,
		// currency }], amounts in the cents of the currency paid in. Null until
		// it could be worked out, an empty list when nothing is owed.
		refund: jsonb(),
		// `open` (refund still owed) | `refunded` | `no_refund` (nothing was owed).
		status: varchar({ length: 20 }).default('open').notNull(),
		refunded_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }),
		// When the operator was last reminded of a refund still owed.
		reminded_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' })
	},
	(table) => [
		index('purchase_withdrawals_user_id_idx').on(table.user_id),
		// One withdrawal per purchase: a second click finds the first.
		uniqueIndex('purchase_withdrawals_stripe_subscription_id_key').on(table.stripe_subscription_id),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'purchase_withdrawals_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('set null')
	]
);

export const usage_counters = pgTable(
	'usage_counters',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		period: varchar({ length: 7 }).notNull(),
		ai_generations: integer().default(0).notNull(),
		ai_followups: integer().default(0).notNull(),
		job_matches: integer().default(0).notNull(),
		scrape_runs: integer().default(0).notNull(),
		pdf_exports: integer().default(0).notNull(),
		resume_parses: integer().default(0).notNull(),
		extra_ai_generations: integer().default(0).notNull(),
		extra_ai_followups: integer().default(0).notNull(),
		extra_job_matches: integer().default(0).notNull(),
		extra_scrape_runs: integer().default(0).notNull()
	},
	(table) => [
		index('usage_counters_period_idx').using('btree', table.period.asc().nullsLast()),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'usage_counters_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade'),
		unique('usage_counters_user_id_period_key').on(table.user_id, table.period)
	]
);

export const credit_balances = pgTable(
	'credit_balances',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		// The day the period started, or `once` for the free plan's allowance,
		// which no new period replaces.
		period: varchar({ length: 10 }).notNull(),
		credits_used: credits().default(0).notNull(),
		// The part of `credits_used` the period started with: what the one before
		// it used past its allowance. Kept so the billing page can say so.
		credits_carried: credits().default(0).notNull(),
		credits_allowance: credits().default(0).notNull(),
		// The plan `credits_allowance` was last worked out for. A different plan
		// in the same period is a plan change, and an upgrade then adds only the
		// share of the difference that the days left pay for. Null on rows from
		// before 0116, whose allowance is read as their plan's.
		allowance_plan: varchar({ length: 50 })
	},
	(table) => [
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'credit_balances_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade'),
		unique('credit_balances_user_id_period_key').on(table.user_id, table.period)
	]
);

// Purchased credits, one balance per user. They used to sit on the period's
// credit_balances row (`extra_credits`), so the next period, a renewal or a
// plan start, hid what the user had paid for. The period allowance is spent
// first and this only after it; credit_purchases stays the payment record.
export const credit_wallets = pgTable(
	'credit_wallets',
	{
		user_id: text().primaryKey().notNull(),
		balance: credits().default(0).notNull(),
		updated_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow().notNull()
	},
	(table) => [
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'credit_wallets_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade'),
		check('credit_wallets_balance_check', sql`${table.balance} >= 0`)
	]
);

export const credit_transactions = pgTable(
	'credit_transactions',
	{
		id: serial().primaryKey().notNull(),
		user_id: text().notNull(),
		amount: credits().notNull(),
		balance_after: credits(),
		operation: varchar({ length: 100 }).notNull(),
		description: text(),
		metadata: jsonb(),
		created_at: timestamp({ precision: 6, withTimezone: true, mode: 'date' }).defaultNow().notNull()
	},
	(table) => [
		index('credit_transactions_operation_idx').using('btree', table.operation.asc().nullsLast()),
		index('credit_transactions_user_id_created_idx').using(
			'btree',
			table.user_id.asc().nullsLast(),
			table.created_at.asc().nullsLast()
		),
		foreignKey({
			columns: [table.user_id],
			foreignColumns: [users.id],
			name: 'credit_transactions_user_id_fkey'
		})
			.onUpdate('cascade')
			.onDelete('cascade')
	]
);

export type BillingCustomers = typeof billing_customers.$inferSelect;

export type Subscriptions = typeof subscriptions.$inferSelect;

export type CreditPurchases = typeof credit_purchases.$inferSelect;

export type UsageCounters = typeof usage_counters.$inferSelect;

export type CreditBalances = typeof credit_balances.$inferSelect;

export type CreditWallets = typeof credit_wallets.$inferSelect;

export type CreditTransactions = typeof credit_transactions.$inferSelect;
