/**
 * Column types drizzle does not ship.
 */
import { customType } from 'drizzle-orm/pg-core';

/** Postgres `tsvector`, which drizzle has no column type for. Only used for
 *  generated full-text columns; nothing reads it back as a value. */
export const tsvector = customType<{ data: string }>({
	dataType() {
		return 'tsvector';
	}
});
