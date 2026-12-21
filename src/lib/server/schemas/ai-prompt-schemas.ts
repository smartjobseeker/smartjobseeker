/**
 * Zod schemas for AI prompt structured outputs
 * Each schema corresponds to a prompt request type that uses structured output
 *
 * NOTE: Only prompts that use structured JSON output are defined here.
 * Prompts that return plain text (like write_cover_letter, answer_application_question)
 * do not require schemas.
 */

import { z } from 'zod';

/**
 * Schema for extract_job_data prompt
 * Extracts structured data from individual job posting pages
 */
// LLMs sometimes return the string "null" instead of JSON null
const coerceNull = (v: unknown) => (v === 'null' || v === 'none' || v === 'N/A' ? null : v);

// Helper for optional nullable fields (field can be missing, null, or have a value)
const optionalNullableString = () => z.preprocess(coerceNull, z.string().optional().nullable());
const optionalNullableNumber = () =>
	z.preprocess(
		(v) => {
			const n = coerceNull(v);
			// Coerce numeric strings like "50000" to actual numbers
			if (typeof n === 'string' && /^\d+(\.\d+)?$/.test(n.trim())) return Number(n);
			return n;
		},
		z
			.number()
			.optional()
			.nullable()
			.transform((v) => (v != null ? Math.round(v) : v))
	);
const optionalNullableArray = () =>
	z.preprocess(coerceNull, z.array(z.string()).optional().nullable());

/**
 * ISO 4217 currency code, uppercased. Anything that isn't three letters — a
 * symbol, a name like "euros", a stray range — becomes null rather than being
 * stored as a bogus code.
 *
 * Deliberately not restricted to a fixed list: `fx_rates` carries ~30
 * currencies and a code outside it still displays correctly, it just can't be
 * converted (`convertCurrency` returns null and comparisons degrade to
 * "unknown"). That's strictly better than dropping the salary entirely, which
 * is what the old EUR/USD/GBP-only prompt did to every other currency.
 */
const coerceCurrency = (v: unknown) => {
	const c = coerceNull(v);
	if (typeof c !== 'string') return c;
	const upper = c.trim().toUpperCase();
	return /^[A-Z]{3}$/.test(upper) ? upper : null;
};

const optionalNullableCurrency = () =>
	z.preprocess(coerceCurrency, z.string().optional().nullable());

export const extractJobDataSchema = z
	.object({
		title: optionalNullableString().describe('Job title'),
		job_description: optionalNullableString().describe('Full job description'),
		company_description: optionalNullableString().describe('Company description'),
		company: optionalNullableString().describe(
			'Name of the company that is hiring for this position'
		),
		job_poster: optionalNullableString().describe(
			'Name of recruiter, recruitment agency, or person who posted the job (NOT the hiring company)'
		),
		date_posted: optionalNullableString().describe('Date the job was posted (ISO 8601 format)'),
		closes_on: optionalNullableString().describe(
			'Last day to apply, as YYYY-MM-DD, or MM-DD when the posting gives no year'
		),
		location: optionalNullableString().describe('Physical office location (city, region, country)'),
		remote: optionalNullableString().describe('Work location type (remote, hybrid, or onsite)'),
		experience_levels: optionalNullableArray().describe(
			'Array of applicable experience levels (entry, junior, mid, senior, lead, principal, executive)'
		),
		job_type: optionalNullableString().describe('Employment type'),
		salary_min: optionalNullableNumber().describe('Minimum salary amount'),
		salary_max: optionalNullableNumber().describe('Maximum salary amount'),
		salary_currency: optionalNullableCurrency().describe(
			'ISO 4217 currency code as stated in the posting (EUR, USD, GBP, DKK, SEK, CHF, …)'
		),
		salary_period: optionalNullableString().describe(
			'Pay period (hour, day, week, month, year, project)'
		),
		salary_duration_weeks: optionalNullableNumber().describe(
			'For project/fixed-price jobs: estimated duration in weeks. null for periodic salaries.'
		),
		skills_required: optionalNullableArray().describe(
			'Array of REQUIRED skills the job asks for, ordered by importance (most critical first). Short noun phrases naming a capability, in any field — not only technologies, and never a requirement sentence.'
		),
		skills_preferred: optionalNullableArray().describe(
			'Array of PREFERRED/nice-to-have skills, ordered by importance (most desired first). Same form as skills_required.'
		),
		responsibilities: optionalNullableArray().describe(
			'Array of key job responsibilities/duties, ordered by importance'
		),
		soft_skills: optionalNullableArray().describe(
			'Array of soft skills/personality traits (communication, leadership, teamwork, etc.)'
		),
		status: optionalNullableString().describe(
			'Whether the job is currently accepting applications'
		),
		source_url: optionalNullableString().describe(
			'Direct URL to this specific job posting, if one appears in the content'
		)
	})
	.passthrough(); // Allow extra keys LLMs may add like $schema, definitions

/**
 * One header field as the extract_job_header prompt returns it: the value and
 * the line of the posting it was read from. A bare string — a model skipping
 * the object — is kept as a value with no quote, which the grounding check in
 * extracted-header.ts then rejects, rather than being coerced into evidence
 * it never had.
 */
const groundedField = () =>
	z.preprocess(
		(v) => {
			const c = coerceNull(v);
			return typeof c === 'string' ? { value: c, quote: null } : c;
		},
		z
			.object({
				value: optionalNullableString(),
				quote: optionalNullableString()
			})
			.passthrough()
			.optional()
			.nullable()
	);

/**
 * Schema for extract_job_header prompt — the narrow second pass over a pasted
 * posting for title, company, recruiter and location, each with the sentence
 * it was taken from. See header-recovery.ts for why the quote is the point.
 */
export const extractJobHeaderSchema = z
	.object({
		title: groundedField().describe('The role, with the line it was read from'),
		company: groundedField().describe('The hiring organisation, with the line it was read from'),
		job_poster: groundedField().describe(
			'The agency, platform or recruiter presenting the posting, with the line it was read from'
		),
		location: groundedField().describe('The work location, with the line it was read from'),
		suggested_title: optionalNullableString().describe(
			'When the posting names no role: a short description of the work, for the applicant to keep or replace'
		)
	})
	.passthrough();

/**
 * Schema for extract_job_requirements: the formal requirements one posting
 * states (lib/job-requirements.ts). Kind and levels are plain types here and
 * checked by the caller (jobs/requirements.ts), which drops an entry it cannot
 * use rather than failing the posting: no transforms, so the schema converts
 * to JSON Schema for structured output on every provider.
 */
export const extractJobRequirementsSchema = z
	.object({
		requirements: z
			.array(
				z
					.object({
						kind: z
							.string()
							.describe('education, language, certificate, permit, licence, clearance or other'),
						text: z.string().describe("The posting's own words for it, copied exactly"),
						required: z.boolean().describe('False when the posting makes it a plus'),
						allows_equivalent: z
							.boolean()
							.describe('True when the posting accepts something else in its place'),
						level: z
							.number()
							.nullable()
							.optional()
							.describe('Education: EQF 1-8. Language: CEFR 1-6. Null when not stated'),
						language: optionalNullableString().describe('Language: ISO 639-1 code'),
						field: optionalNullableString().describe(
							'Education: the field of study. Certificate or licence: its name'
						)
					})
					.passthrough()
			)
			.describe('Every formal requirement, once each; empty when the posting states none')
	})
	.passthrough();

/**
 * Schema for split_job_postings — where each posting in a pasted text or file
 * starts and ends, by line number (see jobs/split-postings.ts). Lines, not
 * text: the app cuts the input itself, so a posting is stored as given.
 */
export const splitJobPostingsSchema = z
	.object({
		postings: z
			.array(
				z
					.object({
						start_line: z.number().describe("The posting's first line"),
						end_line: z.number().describe("The posting's last line"),
						title: optionalNullableString().describe('The role as the text names it')
					})
					.passthrough()
			)
			.describe('Each opening in the text, in order, once')
	})
	.passthrough();

/**
 * Schema for score_job_match prompt
 * Evaluates how well a job matches a candidate's profile
 */
export const scoreJobMatchSchema = z.object({
	/**
	 * Deliberately NOT `.int()`. gpt-oss answers a "0-100" percentage with a
	 * fraction whenever the arithmetic produces one — `62.5` for 5 of 8 skills —
	 * and an int constraint turns that into a Zod failure that discards the
	 * *whole* match: the job goes unscored rather than scored 62.5. That was
	 * ~10-14 lost scores a day on preview (GlitchTip 12777, 463 events since
	 * May) for a value neither field needs to be an integer to produce.
	 *
	 * Rounding happens downstream either way, so nothing gains from rejecting
	 * here: `score` is blended and `Math.round`ed in `calculateMatch`, and the
	 * model's `skill_match_percentage` is discarded outright in favour of a
	 * count computed from the validated skill matches. The bounds stay — those
	 * catch a model answering on the wrong scale, which is a real error.
	 */
	score: z.number().min(0).max(100).describe('Overall match score'),
	summary: z
		.string()
		.describe(
			'One concise sentence (max 100 chars) summarizing why this job matches the candidate'
		),
	skill_match_percentage: z
		.number()
		.min(0)
		.max(100)
		.describe('Percentage of required skills the candidate has'),
	matched_skills: z
		.array(z.string())
		.default([])
		.describe(
			'EXACT skill names from job.skills_required or job.skills_preferred that the candidate has. Copy strings verbatim - do not paraphrase.'
		),
	strengths: z
		.array(z.string())
		.min(0)
		.max(10)
		.describe('Top 3-5 reasons why this is a good match'),
	gaps: z
		.array(z.string())
		.min(0)
		.max(10)
		.describe("Areas where candidate doesn't meet requirements")
});

/**
 * Schema for explain_job_match: the text a match Jev scored is shown with,
 * written when the job is opened (ai-chat/match-explanation.ts). The same three
 * fields score_job_match writes, without the score it no longer decides.
 */
export const explainJobMatchSchema = z.object({
	summary: z
		.string()
		.describe('One or two sentences: why this job scored what it did for this candidate'),
	strengths: z
		.array(z.string())
		.max(10)
		.describe('Up to 5 reasons this job suits the candidate, most important first'),
	gaps: z
		.array(z.string())
		.max(10)
		.describe("Areas where the candidate doesn't fully meet the requirements, most important first")
});

/**
 * Schema for check_login_state prompt
 * Determines if user is logged in after navigating to login page
 */
export const checkLoginStateSchema = z.object({
	is_logged_in: z.boolean().describe('True if user appears to be logged in (not on a login page)'),
	confidence: z.enum(['high', 'medium', 'low']).describe('Confidence level in the determination'),
	reason: z.string().describe('Brief explanation of the determination')
});

/**
 * Schema for find_next_page_button prompt
 * Finds pagination button using data-xxx markers
 */
export const findNextPageButtonSchema = z.object({
	found: z.boolean().describe('True if a next page button was found'),
	dataXxxId: z
		.number()
		.int()
		.nullable()
		.describe('The data-xxx attribute value of the next button, or null if not found'),
	paginationType: z
		.enum(['next_prev', 'load_more', 'none'])
		.describe('The type of pagination button found')
});

/**
 * Schema for extract_jobs_from_search_page prompt
 * Extracts job information from search results page (SPA click-scraper)
 */
export const extractJobsFromSearchPageSchema = z
	.object({
		jobs: z.array(
			z
				.object({
					clickableId: z
						.number()
						.int()
						.nullable()
						.describe('EXACT data-xxx from HTML - do not invent. null if no data-xxx found'),
					title: z.string().nullable().describe('Job title/position name'),
					company: z.string().nullable().describe('Company or employer name'),
					location: z
						.string()
						.nullable()
						.describe('Physical office location (city, region, country)'),
					salary_min: z
						.preprocess((v) => {
							const n = coerceNull(v);
							return typeof n === 'string' && /^\d+(\.\d+)?$/.test(n.trim()) ? Number(n) : n;
						}, z.number().nullable())
						.describe('Minimum salary as numeric value only'),
					salary_max: z
						.preprocess((v) => {
							const n = coerceNull(v);
							return typeof n === 'string' && /^\d+(\.\d+)?$/.test(n.trim()) ? Number(n) : n;
						}, z.number().nullable())
						.describe('Maximum salary as numeric value only'),
					salary_currency: z
						.preprocess(coerceCurrency, z.string().nullable())
						.describe('ISO 4217 currency code as stated (USD, EUR, DKK, etc.)'),
					salary_period: z
						.string()
						.nullable()
						.describe('Salary period (year, month, week, hour, day, project)'),
					salary_duration_weeks: z
						.number()
						.nullable()
						.optional()
						.describe('For project/fixed-price: duration in weeks'),
					skills_required: z
						.array(z.string())
						.nullable()
						.describe('Array of REQUIRED skills, ordered by importance (most critical first)'),
					skills_preferred: z
						.array(z.string())
						.nullable()
						.describe('Array of PREFERRED skills, ordered by importance (most desired first)'),
					remote: z.string().nullable().describe('Work location type (remote, hybrid, or onsite)'),
					date_posted: z
						.string()
						.nullable()
						.describe('Date posted - preserve original format from HTML')
				})
				.passthrough() // Allow extra fields LLMs might add
		)
	})
	.passthrough(); // Allow extra keys like pattern, jobCount that LLMs might add

/**
 * Schema for tailor_resume_selection prompt
 *
 * The model reviews a shortlist the deterministic layers already produced and
 * says which entries it would drop, keep, or mark essential (must) for this
 * job. Deliberately loose — `ref` and `action` are plain strings, validated in
 * code against the shortlist — because a strict enum here buys nothing (an
 * unknown ref is dropped either way) and costs a retry loop when the model
 * answers with a near-miss. Same lesson as the capability proposals: a flat
 * LIST of decisions survives round trips that an object with optional keys
 * does not.
 */
export const tailorResumeSelectionSchema = z.object({
	decisions: z
		.array(
			z
				.object({
					ref: z.string().describe('The exact ref string from the shortlist, e.g. "bullet:412".'),
					action: z.string().describe('One of "must", "keep" or "drop".'),
					reason: z.string().describe('One short sentence, addressed to the applicant, saying why.')
				})
				.passthrough()
		)
		.describe('One entry per shortlist item you want to change or confirm.')
});

/**
 * Schema for extract_matched_skills prompt
 * Extracts which job skills the candidate has via semantic matching
 * Returns job skill strings (not candidate skill names) that the candidate matches
 */
export const extractMatchedSkillsSchema = z.object({
	matched_skills: z
		.array(z.string())
		.describe(
			'Job skills from the provided list that the candidate possesses (exact job skill strings).'
		)
});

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
			period: z.string().nullable().describe('year, month, day or hour.'),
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
 * Preprocess to normalize the "text" key from LLMs that use alternative names
 * (e.g. "coverLetter", "cover_letter", "letter", "content", "email")
 */
const normalizeTextKey = (val: unknown) => {
	if (val && typeof val === 'object') {
		const obj = val as Record<string, unknown>;

		// If "text" exists but is an array (e.g. structured cheat sheet), flatten to markdown
		if ('text' in obj && Array.isArray(obj.text)) {
			const flatten = (items: unknown[]): string =>
				items
					.map((item) => {
						if (typeof item === 'string') return item;
						if (item && typeof item === 'object') {
							const o = item as Record<string, unknown>;
							const parts: string[] = [];
							if (typeof o.title === 'string') parts.push(`## ${o.title}`);
							if (Array.isArray(o.points)) {
								parts.push(...o.points.map((p: unknown) => `- ${p}`));
							}
							if (typeof o.content === 'string') parts.push(o.content);
							return parts.join('\n');
						}
						return String(item);
					})
					.join('\n\n');
			return { ...obj, text: flatten(obj.text) };
		}

		// If "text" key is missing, try alternative key names
		if (!('text' in obj)) {
			const altKeys = [
				'letter',
				'coverLetter',
				'cover_letter',
				'cheatSheet',
				'cheat_sheet',
				'content',
				'email',
				'body',
				'revisedLetter',
				'revised_letter',
				'revisedText',
				'revised_text'
			];
			for (const key of altKeys) {
				if (key in obj && typeof obj[key] === 'string') {
					return { ...obj, text: obj[key] };
				}
			}
		}
	}
	return val;
};

/**
 * Schema for text generation prompts (cover letter, cheat sheet, etc.)
 * Returns the text content only, no preamble or commentary.
 */
export const writeLetterSchema = z.preprocess(
	normalizeTextKey,
	z.object({
		// Feedback is declared FIRST on purpose: gpt-oss tends to drop a trailing
		// short field after emitting a long one, so writing the short note before
		// the long text makes it far more likely to be included.
		// Optional so a response that still drops it (or uses the legacy `letter`
		// key) validates — it degrades to no feedback bubble rather than failing
		// the whole generation.
		feedback: z
			.string()
			.optional()
			.describe(
				'A brief note (1-2 sentences) to the applicant citing the SPECIFIC profile experiences, skills, or projects you drew on to write this. Name the actual entries; be concrete.'
			),
		text: z.string().describe('The complete text, ready to use. No preamble or commentary.')
	})
);

/**
 * Schema for text followup prompts (feedback-based revisions)
 * Returns the revised text plus brief feedback on the user's version.
 */
export const followupLetterSchema = z.preprocess(
	normalizeTextKey,
	z.object({
		// Nullable AND optional: the model returns text only when it writes/changes
		// the answer. When the user just asked a question or wanted advice, it
		// replies in `feedback` and leaves text null/absent (no new version).
		text: z
			.string()
			.nullable()
			.optional()
			.describe(
				'The complete revised text, ready to use. Include ONLY when the user asked you to write or change the answer. Set to null when they asked a question or wanted advice/discussion — put your reply in feedback instead.'
			),
		feedback: z
			.string()
			.optional()
			.describe(
				"Your reply to the user's message. When you wrote/changed the text: a brief note of what you did. When they asked a question or wanted advice: your full, specific answer/advice."
			)
	})
);

/**
 * Schema for text review prompts
 * Returns feedback (markdown) and optionally a revised version of the text.
 */
export const reviewLetterSchema = z.object({
	feedback: z
		.string()
		.describe(
			'A single markdown string with concise, friendly feedback. What works, what to improve, with specific suggestions. NOT an array — one cohesive markdown text.'
		),
	revisedText: z
		.string()
		.nullable()
		.describe(
			'The complete revised text incorporating suggestions. Include ONLY when substantive changes are needed. Set to null when the text is good and feedback is minor (e.g. small tweaks the user can make themselves). Plain text, ready to use as-is. No markdown formatting, no preamble.'
		)
});

/**
 * Schema for write_star_story prompt.
 *
 * The story narrative comes back as ONE markdown document in `text` (## Situation
 * / ## Task / ## Action / ## Result / optional ## Reflection) — the editor splits
 * it into the STAR columns via $lib/interview/star. `title` is only applied when
 * the story doesn't have one yet. Reuses normalizeTextKey so a stray `content`/
 * `story` key or an accidentally-arrayed body still validates.
 */
export const writeStarStorySchema = z.preprocess(
	normalizeTextKey,
	z.object({
		// Declared first: gpt-oss tends to drop a trailing short field after a long
		// one, so the short note precedes the long narrative. Optional → a dropped
		// note degrades to no feedback bubble rather than failing the generation.
		feedback: z
			.string()
			.optional()
			.describe(
				'A brief note (1-2 sentences) to the applicant citing the SPECIFIC profile experiences, projects, or roles you drew on. Name the actual entries; be concrete.'
			),
		text: z
			.string()
			.describe(
				"The complete STAR story as markdown with '## Situation', '## Task', '## Action', '## Result' headings and an optional '## Reflection'. First person, ready to use. No preamble, no other headings."
			),
		title: z
			.string()
			.optional()
			.nullable()
			.describe(
				"A short, specific title for this story (≤60 chars), e.g. 'Led the migration off a jammed job queue'. Only used when the story has no title yet."
			)
	})
);

/**
 * Schema for write_or_advise_star_story — the unified STAR entry point. Nullable
 * text (null when the model advised instead of writing), a feedback reply, and
 * an optional title used only when writing a story that has none yet. Reuses
 * normalizeTextKey so a stray `story`/`content` key still validates.
 */
export const writeOrAdviseStorySchema = z.preprocess(
	normalizeTextKey,
	z.object({
		text: z
			.string()
			.nullable()
			.optional()
			.describe(
				'The complete STAR story as markdown (## Situation / ## Task / ## Action / ## Result, optional ## Reflection). Include ONLY when writing the story. Set to null when the applicant asked a question or wanted advice — put your reply in feedback instead.'
			),
		feedback: z
			.string()
			.optional()
			.describe(
				'Your reply. When you wrote the story: a brief grounding note naming the profile experiences you drew on. When they asked a question or wanted advice: your full, specific answer.'
			),
		title: z
			.string()
			.optional()
			.nullable()
			.describe(
				'A short, specific title (≤60 chars). Only when you wrote the story and it has no title yet.'
			)
	})
);

/**
 * Schema for write_prep_sheet — a profile-level interview cheat sheet. One
 * markdown document in `text`, a grounding note in `feedback`, and a `title`
 * applied only when the sheet has none yet. Reuses normalizeTextKey so a stray
 * `content`/`sheet` key or an accidentally-arrayed body still validates.
 */
export const writePrepSheetSchema = z.preprocess(
	normalizeTextKey,
	z.object({
		feedback: z
			.string()
			.optional()
			.describe(
				'A brief note (1-2 sentences) citing the SPECIFIC profile experiences, skills, or projects you built the sheet around. Name the actual entries; be concrete.'
			),
		text: z
			.string()
			.describe(
				'The complete cheat sheet as a single markdown string — headers, bullets, bold. Scannable quick-reference, not prose. No preamble.'
			),
		title: z
			.string()
			.optional()
			.nullable()
			.describe(
				'A short, specific title for this cheat sheet (≤60 chars). Only used when the sheet has no title yet.'
			)
	})
);

/**
 * Schema for write_or_advise_prep_sheet — the unified cheat-sheet entry point.
 * Nullable text (null when the model advised instead of writing), a feedback
 * reply, and an optional title used only when writing a sheet that has none yet.
 */
export const writeOrAdvisePrepSheetSchema = z.preprocess(
	normalizeTextKey,
	z.object({
		text: z
			.string()
			.nullable()
			.optional()
			.describe(
				'The complete cheat sheet as a single markdown string. Include ONLY when writing the sheet. Set to null when the applicant asked a question or wanted advice — put your reply in feedback instead.'
			),
		feedback: z
			.string()
			.optional()
			.describe(
				'Your reply. When you wrote the sheet: a brief grounding note naming the profile experiences you drew on. When they asked a question or wanted advice: your full, specific answer.'
			),
		title: z
			.string()
			.optional()
			.nullable()
			.describe(
				'A short, specific title (≤60 chars). Only when you wrote the sheet and it has no title yet.'
			)
	})
);

/**
 * Schema for write_or_advise_post: a blog post on the portfolio site. Text is
 * null whenever the model advised or asked for material instead of writing,
 * which is what it must do when the applicant gave it nothing to write from.
 */
export const writeOrAdvisePostSchema = z.preprocess(
	normalizeTextKey,
	z.object({
		text: z
			.string()
			.nullable()
			.optional()
			.describe(
				"The complete post body as a single markdown string, written only from the applicant's own material. Null when they asked a question, wanted advice, or gave no material to write from: put your reply in feedback instead."
			),
		feedback: z
			.string()
			.optional()
			.describe(
				'Your reply. When you wrote the post: what you built it from and anything to check. Otherwise: your advice, or the questions whose answers would let them write it.'
			),
		title: z
			.string()
			.optional()
			.nullable()
			.describe('A short, specific title (≤70 chars). Only when you wrote the post.')
	})
);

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
 * Schema for revise_application_question prompt
 *
 * The model returns just the revised answer text (no feedback). A bare string
 * or `{ text }` is coerced into `{ revisedText }` to tolerate gpt-oss shape
 * drift, mirroring the other structured prompts.
 */
export const reviseAnswerSchema = z.preprocess(
	(value) => {
		if (typeof value === 'string') return { revisedText: value };
		if (value && typeof value === 'object' && !('revisedText' in value)) {
			const v = value as Record<string, unknown>;
			if (typeof v.text === 'string') return { revisedText: v.text };
			if (typeof v.answer === 'string') return { revisedText: v.answer };
		}
		return value;
	},
	z.object({
		revisedText: z
			.string()
			.describe(
				'The complete revised answer, plain text, ready to paste. No preamble or markdown headers.'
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

/**
 * Schema for propose_project_from_code.
 *
 * Same gpt-oss defences as extract_document, plus one of its own: the model
 * likes to answer `questions` as an array of plain strings even when told to
 * return objects, so a bare string is lifted into `{ question, evidence: '' }`
 * rather than dropped. A question with no stated evidence is still a usable
 * question; discarding it would silently thin the only output of this prompt
 * that cannot be re-derived from the code.
 */
export const proposeProjectFromCodeSchema = z
	.object({
		description: z
			.preprocess(
				(v) => (Array.isArray(v) ? v.join('\n\n') : coerceNull(v)),
				z.string().optional().nullable()
			)
			.describe('Rewritten CV description, first person, problem then action'),
		// Empty is the CORRECT answer whenever the files assert no result — the
		// prompt is told to ask about it instead. Optional here so an omission
		// reads as "none found" rather than failing the whole proposal.
		outcome: z
			.preprocess(
				(v) => (Array.isArray(v) ? v.join(' ') : coerceNull(v)),
				z.string().optional().nullable()
			)
			.describe('What changed because of the work, only if the files assert it'),
		technologies: z
			.preprocess((v) => {
				const n = coerceNull(v);
				if (typeof n === 'string') {
					return n
						.split(',')
						.map((t) => t.trim())
						.filter(Boolean);
				}
				return n ?? [];
			}, z.array(z.string()).default([]))
			.describe('Technologies visibly used in the code'),
		questions: z
			.preprocess(
				(v) => {
					const n = coerceNull(v);
					if (!Array.isArray(n)) return [];
					return n.map((item) =>
						typeof item === 'string' ? { question: item, evidence: '' } : item
					);
				},
				z
					.array(z.object({ question: z.string(), evidence: z.string().default('') }).passthrough())
					.default([])
			)
			.describe('Questions only the applicant can answer, with the code observation behind each')
	})
	.passthrough();

/**
 * Schema for write_achievement_from_answer.
 *
 * `usedFromAnswer` is not decoration: it is the model quoting the part of the
 * applicant's own words that supports the claim, so a caller (or a reviewer)
 * can see at a glance whether an outcome in the bullet came from them or from
 * the model. Defaulted to "" rather than required, because an answer with no
 * outcome in it is a legitimate case and must still produce a bullet.
 */
export const writeAchievementFromAnswerSchema = z
	.object({
		achievement: z
			.preprocess(
				(v) => (Array.isArray(v) ? v.join(' ') : coerceNull(v)),
				z.string().optional().nullable()
			)
			.describe('One CV achievement line'),
		usedFromAnswer: z
			.preprocess((v) => coerceNull(v) ?? '', z.string().default(''))
			.describe("Verbatim quote from the applicant's answer supporting the claim")
	})
	.passthrough();

/**
 * A list of interview questions, as both project-interview prompts return them.
 *
 * Plain on purpose, like every schema a writing prompt sends: these go to
 * Gemini as its `responseSchema`, which cannot represent a transform, so a
 * `preprocess` here fails every call. The lenient reading (a bare string for a
 * question, a missing field) is `cleanQuestions` and `cleanDraft` in
 * profile/project-interview.ts.
 */
const interviewQuestionsField = z.array(
	z.object({
		question: z.string(),
		why: z.string().optional().describe('What the answer would fill, in a few words')
	})
);

/** Schema for ask_project_interview_questions. */
export const askProjectInterviewQuestionsSchema = z.object({
	questions: interviewQuestionsField.describe('The next questions to ask, with what each fills')
});

/**
 * Schema for write_project_from_interview.
 *
 * The other text fields are optional: an empty outcome is the correct answer
 * when the applicant gave none, and must not fail the draft. The name, the
 * description and the follow-ups are required: with every field optional,
 * Gemini's structured output returned the name alone in most runs, and the
 * draft came back without a description (llm:smoke, 2026-12-17).
 */
export const writeProjectFromInterviewSchema = z.object({
	name: z.string().describe('Past-tense project name, at most 60 characters'),
	project_role: z.string().optional().describe('Their role on the project, or ""'),
	description: z.string().describe('First person, what it was and what they did'),
	outcome: z.string().optional().describe('What changed, only from their answers'),
	technologies: z.array(z.string()).optional().describe('Technologies they named for this project'),
	outcomeFrom: z
		.string()
		.optional()
		.describe('Verbatim quote of their answer the outcome rests on'),
	followUps: interviewQuestionsField.describe(
		'At most two questions for what the draft left out; an empty list when nothing is'
	)
});

export const aiPromptSchemas = {
	extract_job_data: extractJobDataSchema,
	split_job_postings: splitJobPostingsSchema,
	extract_job_header: extractJobHeaderSchema,
	extract_job_requirements: extractJobRequirementsSchema,
	derive_record_metadata: deriveRecordMetadataSchema,
	digest_activity_entry: digestActivityEntrySchema,
	summarize_application: summarizeApplicationSchema,
	extract_document: extractDocumentSchema,
	propose_project_from_code: proposeProjectFromCodeSchema,
	write_achievement_from_answer: writeAchievementFromAnswerSchema,
	ask_project_interview_questions: askProjectInterviewQuestionsSchema,
	write_project_from_interview: writeProjectFromInterviewSchema,
	extract_jobs_from_search_page: extractJobsFromSearchPageSchema,
	score_job_match: scoreJobMatchSchema,
	explain_job_match: explainJobMatchSchema,
	extract_matched_skills: extractMatchedSkillsSchema,
	find_next_page_button: findNextPageButtonSchema,
	check_login_state: checkLoginStateSchema,
	write_cover_letter: writeLetterSchema,
	// Model decides per-message: a full draft (text set) or advice (text null).
	write_or_advise_cover_letter: followupLetterSchema,
	write_or_advise_cheat_sheet: followupLetterSchema,
	write_or_advise_email: followupLetterSchema,
	write_or_advise_application_question: followupLetterSchema,
	write_or_advise_star_story: writeOrAdviseStorySchema,
	write_cheat_sheet: writeLetterSchema,
	write_email: writeLetterSchema,
	answer_application_question: writeLetterSchema,
	followup_letter: followupLetterSchema,
	followup_application_question: followupLetterSchema,
	review_cover_letter: reviewLetterSchema,
	review_cheat_sheet: reviewLetterSchema,
	review_email: reviewLetterSchema,
	review_application_question: reviewLetterSchema,
	write_star_story: writeStarStorySchema,
	followup_star_story: followupLetterSchema,
	review_star_story: reviewLetterSchema,
	// Profile-level interview cheat sheets ("prep sheets"). advise_prep_sheet
	// returns plain markdown (no schema), like the other advise_* prompts.
	write_prep_sheet: writePrepSheetSchema,
	write_or_advise_prep_sheet: writeOrAdvisePrepSheetSchema,
	followup_prep_sheet: followupLetterSchema,
	review_prep_sheet: reviewLetterSchema,
	// Blog posts. advise_post returns plain markdown, like the other advise_*.
	write_or_advise_post: writeOrAdvisePostSchema,
	followup_post: followupLetterSchema,
	review_post: reviewLetterSchema,
	extract_qa_pairs: extractQaPairsSchema,
	revise_application_question: reviseAnswerSchema,
	tailor_resume_selection: tailorResumeSelectionSchema
} as const;

/**
 * Get Zod schema for a prompt request
 * @param request - Prompt request identifier
 * @returns Zod schema or undefined if not found
 */
export function getSchemaForPrompt(request: string) {
	return aiPromptSchemas[request as keyof typeof aiPromptSchemas];
}

/**
 * Type helper to infer the output type from a schema
 */
export type AiPromptSchemaOutput<K extends keyof typeof aiPromptSchemas> = z.infer<
	(typeof aiPromptSchemas)[K]
>;
