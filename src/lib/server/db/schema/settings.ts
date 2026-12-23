/**
 * Instance-wide values: configuration and exchange rates.
 */
import {
	foreignKey,
	integer,
	jsonb,
	pgTable,
	serial,
	timestamp,
	varchar
} from 'drizzle-orm/pg-core';
import { profiles } from './profile';

export const config = pgTable(
	'config',
	{
		id: serial().primaryKey().notNull(),
		default_profile: integer()
	},
	(table) => [
		foreignKey({
			columns: [table.default_profile],
			foreignColumns: [profiles.id],
			name: 'config_default_profile_foreign'
		}).onDelete('set null')
	]
);

// Singleton (id = 1) holding the latest currency exchange rates, refreshed by
// the worker's FX job. This row is the single source of truth for salary
// currency conversion; when it's absent, comparisons degrade to "unknown"
// rather than guessing. See cloud/src/worker/salary-refresh.ts refreshFxRates().
export const fx_rates = pgTable('fx_rates', {
	id: integer().primaryKey().notNull(),
	base: varchar({ length: 10 }).default('EUR').notNull(),
	rates: jsonb().notNull(),
	updated_at: timestamp({ withTimezone: true, mode: 'date' }).notNull()
});

export type Config = typeof config.$inferSelect;
