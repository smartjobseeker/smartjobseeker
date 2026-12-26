import { asc, sql, type SQL } from 'drizzle-orm';
import { application_letters, application_questions } from '#lib/server/db/schema.ts';

/**
 * `compareTexts` from $lib/texts/text-order.ts as SQL, one table at a time, for
 * the reads that list a single kind of text: the overview page's letters, and
 * an agent's list of one application's letters or questions. The reasons are
 * there; change the two together.
 *
 * Hoisted: an inline array in a relational query's `with` becomes a readonly
 * tuple and takes the query's inferred return type with it.
 */
export const LETTER_ORDER: SQL[] = [
	sql`${application_letters.sort} ASC NULLS FIRST`,
	sql`${application_letters.date_created} DESC NULLS LAST`,
	asc(application_letters.id)
];
export const QUESTION_ORDER: SQL[] = [
	sql`${application_questions.sort} ASC NULLS LAST`,
	sql`${application_questions.date_created} ASC NULLS LAST`,
	asc(application_questions.id)
];
