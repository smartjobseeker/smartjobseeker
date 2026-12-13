/**
 * Rows in and out of a payload, through a column list.
 *
 * export-columns.ts marks every column of a table carried or left out. For
 * the tables of the full-account export the payload names a carried column by
 * the column's own name, and these two functions are the whole of the mapping
 * in both directions: `carried` writes a row into the payload, `restored`
 * reads a payload object back into the values of an insert. A column added to
 * a table fails the type check until it is in the list, and from the list it
 * reaches both sides without anyone writing it out twice.
 */
import { getTableColumns, type Table } from 'drizzle-orm';

export type ColumnList = Readonly<Record<string, boolean>>;

/** A row as the payload holds it: carried columns only, times as ISO text. */
export type CarriedRow = Record<string, unknown>;

/**
 * The carried columns of a row. A null is left out, like every other optional
 * field of the payload, and a time is written as ISO text.
 */
export function carried(row: Record<string, unknown>, list: ColumnList): CarriedRow {
	const out: CarriedRow = {};
	for (const [column, carry] of Object.entries(list)) {
		if (!carry) continue;
		const value = row[column];
		if (value === null || value === undefined) continue;
		out[column] = value instanceof Date ? value.toISOString() : value;
	}
	return out;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}/;

/**
 * One payload value as its column holds it, or undefined when it cannot be
 * one. A payload is a file someone uploads, so nothing in it is taken on its
 * word: a value of the wrong kind is dropped, never passed to the database to
 * refuse, where it would end the whole import halfway.
 */
function coerce(
	column: { dataType: string; columnType: string; length?: number },
	value: unknown
): unknown {
	switch (column.dataType) {
		case 'date': {
			if (typeof value !== 'string' && typeof value !== 'number') return undefined;
			const at = new Date(value);
			return Number.isNaN(at.getTime()) ? undefined : at;
		}
		case 'boolean':
			return typeof value === 'boolean' ? value : undefined;
		case 'number': {
			const n = typeof value === 'string' ? Number(value) : value;
			if (typeof n !== 'number' || !Number.isFinite(n)) return undefined;
			// A whole-number column refuses a fraction; a double keeps it.
			return column.columnType === 'PgDoublePrecision' || column.columnType === 'PgReal'
				? n
				: Math.trunc(n);
		}
		case 'json':
			return typeof value === 'object' ? value : undefined;
		case 'string': {
			if (column.columnType === 'PgUUID') return undefined;
			if (column.columnType === 'PgNumeric') {
				const n = typeof value === 'string' ? Number(value) : value;
				return typeof n === 'number' && Number.isFinite(n) ? String(n) : undefined;
			}
			if (typeof value !== 'string') return undefined;
			if (column.columnType === 'PgDateString') {
				return DATE_ONLY.test(value) && !Number.isNaN(Date.parse(value.slice(0, 10)))
					? value.slice(0, 10)
					: undefined;
			}
			return column.length ? value.slice(0, column.length) : value;
		}
		default:
			return undefined;
	}
}

/**
 * The values to insert for a payload object: its carried columns, each as its
 * column holds it. Anything else in the object is ignored, so a payload cannot
 * name an id, an owner or a file. `skip` leaves out carried columns the import
 * does not write.
 */
export function restored(
	table: Table,
	list: ColumnList,
	payload: unknown,
	skip: readonly string[] = []
): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return out;
	const columns = getTableColumns(table) as Record<
		string,
		{ dataType: string; columnType: string; length?: number }
	>;
	for (const [name, carry] of Object.entries(list)) {
		if (!carry || skip.includes(name)) continue;
		const column = columns[name];
		const value = (payload as Record<string, unknown>)[name];
		if (!column || value === null || value === undefined) continue;
		const coerced = coerce(column, value);
		if (coerced !== undefined) out[name] = coerced;
	}
	return out;
}

/** A payload field that should be a list, as one. */
export function listOf(value: unknown): unknown[] {
	return Array.isArray(value) ? value : [];
}
