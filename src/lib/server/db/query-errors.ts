/**
 * Keeps the values of a failed query out of its error.
 *
 * Drizzle's message is `Failed query: <sql>` followed by every parameter, and
 * whoever catches it logs it or reports it whole. For a write that is the row:
 * a letter somebody was typing, or a posting of thirty thousand characters. The
 * Postgres error underneath quotes values as well. What is needed to find the
 * bug stays: the SQL, how many values it had, and Postgres's message, code,
 * table, column and constraint.
 *
 * Done where the error is made rather than where it is reported, because over a
 * hundred places log what they catch. Drizzle has no option for it, so this
 * wraps the one method all its Postgres queries run through; the test fails if
 * an upgrade moves that.
 */
import { DrizzleQueryError } from 'drizzle-orm';
import { PgPreparedQuery } from 'drizzle-orm/pg-core';

type Run = (sql: string, params: unknown[], query: () => Promise<unknown>) => Promise<unknown>;

/** Messages that quote what was sent: `invalid input syntax for type date: "…"`. */
const quotesInput = (code: unknown, message: string) =>
	(typeof code === 'string' && code.startsWith('22')) || message.includes('in tsquery');

/** The error Postgres answered with, without the values it repeats. */
function withoutRowValues(cause: Error | undefined): Error | undefined {
	if (!cause || !('code' in cause)) return cause;
	// `detail` is the refused row or key, `where` can hold parameters and JSON.
	for (const field of ['detail', 'where', 'internalQuery']) Reflect.deleteProperty(cause, field);
	if (quotesInput(cause.code, cause.message)) {
		const { message, stack } = cause;
		cause.message = message.replace(/"[^]*"/, '"…"');
		// The stack opens with the message.
		cause.stack = stack?.replace(message, () => cause.message);
	}
	return cause;
}

export function withoutValues(error: unknown): unknown {
	if (!(error instanceof DrizzleQueryError)) return error;
	const count = error.params.length;
	return new DrizzleQueryError(
		error.query,
		count ? [`${count} not shown`] : [],
		withoutRowValues(error.cause)
	);
}

const WRAPPED = Symbol.for('sjs.queryErrorsWithoutValues');

/** Once per process, however often the module is loaded (the dev server reloads it). */
export function keepValuesOutOfQueryErrors(): void {
	const proto = PgPreparedQuery.prototype as unknown as {
		queryWithCache: Run & { [WRAPPED]?: true };
	};
	const run = proto.queryWithCache;
	if (run[WRAPPED]) return;
	proto.queryWithCache = Object.assign(
		async function (this: unknown, ...args: Parameters<Run>) {
			try {
				return await run.apply(this, args);
			} catch (error) {
				throw withoutValues(error);
			}
		},
		{ [WRAPPED]: true as const }
	);
}
