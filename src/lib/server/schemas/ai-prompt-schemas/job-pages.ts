/**
 * What is read off job pages and search pages.
 */
import { z } from 'zod';
import {
	optionalNullableString,
	optionalNullableArray,
	optionalNullableNumber,
	optionalNullableCurrency,
	coerceNull,
	coerceCurrency
} from './coerce';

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
