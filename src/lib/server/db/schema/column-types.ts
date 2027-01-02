/**
 * Column types drizzle does not ship.
 */
import { customType, numeric } from 'drizzle-orm/pg-core';

/** Postgres `tsvector`, which drizzle has no column type for. Only used for
 *  generated full-text columns; nothing reads it back as a value. */
export const tsvector = customType<{ data: string }>({
	dataType() {
		return 'tsvector';
	}
});

/**
 * An amount of credits. With fractions since 2027-01-02: a model call costs what
 * it cost the service, and most are worth less than one credit. `billing/credits.ts`
 * rounds to these four decimals.
 */
export const credits = () => numeric({ precision: 14, scale: 4, mode: 'number' });
