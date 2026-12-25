/**
 * Relations of accounts, sessions, billing and settings.
 */
import { relations } from 'drizzle-orm/relations';
import {
	accounts,
	api_keys,
	billing_customers,
	config,
	contacts,
	credit_balances,
	credit_purchases,
	credit_transactions,
	device_shares,
	profiles,
	search_tasks,
	sessions,
	subscriptions,
	usage_counters,
	users
} from '../schema';

export const configRelations = relations(config, ({ one }) => ({
	profile: one(profiles, {
		fields: [config.default_profile],
		references: [profiles.id]
	})
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
	user: one(users, {
		fields: [sessions.userId],
		references: [users.id]
	})
}));

export const usersRelations = relations(users, ({ many }) => ({
	sessions: many(sessions),
	accounts: many(accounts),
	billing_customers: many(billing_customers),
	subscriptions: many(subscriptions),
	credit_purchases: many(credit_purchases),
	usage_counters: many(usage_counters),
	credit_balances: many(credit_balances),
	credit_transactions: many(credit_transactions),
	contacts_recipient_id: many(contacts, {
		relationName: 'contacts_recipient_id_users_id'
	}),
	contacts_requester_id: many(contacts, {
		relationName: 'contacts_requester_id_users_id'
	}),
	device_shares: many(device_shares)
}));

export const accountsRelations = relations(accounts, ({ one }) => ({
	user: one(users, {
		fields: [accounts.userId],
		references: [users.id]
	})
}));

export const api_keysRelations = relations(api_keys, ({ one, many }) => ({
	user: one(users, {
		fields: [api_keys.user_id],
		references: [users.id]
	}),
	search_tasks: many(search_tasks),
	device_shares: many(device_shares)
}));

export const billing_customersRelations = relations(billing_customers, ({ one }) => ({
	user: one(users, {
		fields: [billing_customers.user_id],
		references: [users.id]
	})
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
	user: one(users, {
		fields: [subscriptions.user_id],
		references: [users.id]
	})
}));

export const credit_purchasesRelations = relations(credit_purchases, ({ one }) => ({
	user: one(users, {
		fields: [credit_purchases.user_id],
		references: [users.id]
	})
}));

export const usage_countersRelations = relations(usage_counters, ({ one }) => ({
	user: one(users, {
		fields: [usage_counters.user_id],
		references: [users.id]
	})
}));

export const credit_balancesRelations = relations(credit_balances, ({ one }) => ({
	user: one(users, {
		fields: [credit_balances.user_id],
		references: [users.id]
	})
}));

export const credit_transactionsRelations = relations(credit_transactions, ({ one }) => ({
	user: one(users, {
		fields: [credit_transactions.user_id],
		references: [users.id]
	})
}));
