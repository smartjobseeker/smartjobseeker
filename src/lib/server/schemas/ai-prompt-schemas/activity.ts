/**
 * What is read out of an application's activity and out of documents.
 */
import { z } from 'zod';
import { coerceNull } from './coerce';

/**
 * Schema for derive_record_metadata.
 *
 * Deliberately LOOSE on the wire — no `.transform()` or `.preprocess()`, which
 * throw "Transforms cannot be represented in JSON Schema" once LangChain
 * converts this for structured output. Tightening happens on our side of the
 * boundary in record-derivation.ts, which is also where an unknown
 * `record_type` or `role` is dropped rather than trusted.
 *
 * Every field is required rather than optional: gpt-oss omits nullable keys
 * unless told not to, and an absent key is indistinguishable from "the model
 * found nothing" — which matters here, because "no contacts" is a real signal
 * (see the authorship aggregate in planning/APPLICATION-ACTIVITY.md).
 */
export const deriveRecordMetadataSchema = z.object({
	title: z
		.string()
		.describe('A short scannable title for this entry, 3-10 words. No trailing period.'),
	record_type: z.string().describe('Exactly one of the allowed type values listed in the prompt.'),
	event_date: z
		.string()
		.nullable()
		.describe('The date the thing described actually happened, as YYYY-MM-DD, or null.'),
	contacts: z
		.array(
			z.object({
				name: z.string().describe("The person's name as written."),
				role: z
					.string()
					.nullable()
					.describe('Exactly one of the allowed role values, or null when unclear.')
			})
		)
		.describe("People from the employer's side named in the entry. Empty array if none.")
});

/**
 * Schema for summarize_application.
 *
 * Loose on the wire for the same reason as deriveRecordMetadataSchema: a
 * `.transform()` here throws "Transforms cannot be represented in JSON Schema"
 * under LangChain. Every key required, because gpt-oss omits nullable ones and
 * an absent `offer` is indistinguishable from "there is no offer" — which is
 * exactly the distinction the comparison spine turns on.
 */
export const summarizeApplicationSchema = z.object({
	summary: z
		.string()
		.describe('3-6 sentences on where this application stands and what has happened.'),
	offer: z
		.object({
			base: z
				.union([z.number(), z.string()])
				.nullable()
				.describe('Base salary as a number, or null.'),
			// string|number throughout, because gpt-oss returns "0.15% over 4 years"
			// for one offer and the bare number 0.15 for the next. Measured: a strict
			// z.string() here failed the whole parse on `equity`, losing the summary
			// and the deadline along with it. Tightening happens in coerceOffer, on
			// our side of the boundary — see the same lesson in record-derivation.ts.
			bonus: z.union([z.string(), z.number()]).nullable(),
			equity: z.union([z.string(), z.number()]).nullable(),
			currency: z.string().nullable().describe('ISO code, e.g. EUR.'),
			period: z
				.string()
				.nullable()
				.describe('year, month, week, day or hour; project for a fixed price.'),
			start_date: z.string().nullable().describe('YYYY-MM-DD or null.'),
			respond_by: z.string().nullable().describe('YYYY-MM-DD or null.'),
			notes: z.union([z.string(), z.number()]).nullable()
		})
		.nullable()
		.describe("The offer's terms, or null when no offer has been made."),
	// Loose on `category` and `record_id` for the same reason as `offer` above:
	// an enum here would fail the WHOLE parse over one invented category, taking
	// the summary and the offer deadline down with it. coerceDetails normalises
	// an unknown category to "other" and drops a citation to an entry that was
	// never shown — see $lib/application-details.ts.
	// An element may also arrive as a string holding the object: gpt-oss did
	// exactly that for one fact out of eleven on a real transcript, and a strict
	// element type threw the whole answer away over it. coerceDetails parses it.
	details: z
		.array(
			z.union([
				z.object({
					category: z
						.string()
						.describe(
							'One of: next_step, people, requirement, compensation, logistics, commitment, role_detail, decision, other.'
						),
					label: z.string().describe('Short noun phrase naming the thing.'),
					value: z.string().describe('The fact itself, in one line.'),
					record_id: z
						.union([z.number(), z.string()])
						.nullable()
						.describe('The [entry N] number this came from, or null.')
				}),
				z.string()
			])
		)
		.describe('Concrete details worth remembering. Empty array when there are none.')
});

/**
 * Schema for digest_activity_entry.
 *
 * Loose on `category` for the same reason as summarizeApplicationSchema's
 * details: an enum would fail the whole parse over one invented category, and
 * the gist with it. coerceDigest normalises on our side (entry-digest.ts).
 */
export const digestActivityEntrySchema = z.object({
	gist: z.string().describe('One or two sentences: what this entry is and what it establishes.'),
	// Object or string, for the reason on summarizeApplicationSchema's details:
	// measured here first, on a 17,000-character call transcript.
	facts: z
		.array(
			z.union([
				z.object({
					category: z
						.string()
						.describe(
							'One of: requirement, compensation, logistics, commitment, role_detail, decision, other.'
						),
					label: z.string().describe('Short noun phrase naming the thing.'),
					value: z.string().describe('The fact itself, in one line, figures as written.')
				}),
				z.string()
			])
		)
		.describe('Facts this entry states. Empty array when there are none.'),
	// Optional, and every field in a round too, though the prompt asks for all of
	// them: gpt-oss leaves out keys it would set to null, and a strict shape here
	// would throw away the gist and the facts over one round's missing `time`.
	// coerceAhead reads an absent field as null and an absent list as empty.
	ahead: z
		.array(
			z.union([
				z.object({
					kind: z
						.string()
						.nullish()
						.describe('One of the round kinds listed in the prompt, or null.'),
					date: z.string().nullish().describe('YYYY-MM-DD, or null.'),
					time: z.string().nullish().describe('HH:MM on a 24-hour clock, or null.'),
					with: z.string().nullish().describe('Who runs it, as the entry says, or null.'),
					about: z
						.string()
						.nullish()
						.describe('Its format, what it covers, any condition on it, or null.')
				}),
				z.string()
			])
		)
		.optional()
		.describe('The rounds still to come, as this entry describes them. Empty array when none.')
});

/**
 * Schema for extract_qa_pairs prompt
 *
 * The LLM splits a free-text blob the applicant pasted into discrete
 * question/answer pairs, preserving their wording verbatim (extraction, not
 * editing). `question` may be an empty string when a chunk is clearly an
 * answer but its question can't be identified — the preview UI surfaces
 * those (and any `confidence: "low"` pair) for the user to fix before the
 * pairs are saved as application_questions rows.
 */
export const extractQaPairsSchema = z.preprocess(
	// gpt-oss sometimes returns the bare array instead of the wrapped object
	// (`[{...}]` rather than `{ pairs: [{...}] }`). Coerce that shape so the
	// extraction doesn't fail on an otherwise-valid response.
	(value) => (Array.isArray(value) ? { pairs: value } : value),
	z.object({
		pairs: z.array(
			z.object({
				question: z
					.string()
					.describe(
						'The question being answered, verbatim. Empty string when the text is clearly an answer but its question cannot be identified.'
					),
				answer: z
					.string()
					.describe("The applicant's answer, verbatim — not rewritten, summarized, or translated."),
				confidence: z
					.enum(['high', 'low'])
					.describe(
						'"low" when the question/answer split was ambiguous (missing or merely-implied question, unclear boundary); otherwise "high".'
					)
			})
		)
	})
);

/**
 * Schema registry mapping request identifiers to Zod schemas
 * This provides type-safe lookup of schemas by prompt request name
 */
/**
 * Schema for extract_document prompt.
 * Summarizes an uploaded document / source-code project into reference notes
 * plus key technologies. gpt-oss sometimes returns the summary as a list of
 * sentences or the keywords as a comma-joined string — coerce both.
 */
export const extractDocumentSchema = z
	.object({
		summary: z
			.preprocess(
				(v) => (Array.isArray(v) ? v.join('\n\n') : coerceNull(v)),
				z.string().optional().nullable()
			)
			.describe('Short reference-notes summary of the document/project'),
		keywords: z
			.preprocess((v) => {
				const n = coerceNull(v);
				if (typeof n === 'string') {
					return n
						.split(',')
						.map((s) => s.trim())
						.filter(Boolean);
				}
				return n ?? [];
			}, z.array(z.string()).default([]))
			.describe('Key technologies/keywords, ordered by prominence')
	})
	.passthrough();
