import { z } from 'zod';
import { FEATURED_RESULT_MAX, FEATURED_SUMMARY_MAX } from '#lib/featured-card.ts';
import { MAX_JOBS_PER_RUN } from '#lib/import-tasks/limits.ts';
import { LOGIN_MODES } from '#lib/import-tasks/sign-in.ts';
import { TASK_BROWSER_PROVIDERS } from '#lib/import-tasks/readiness.ts';
import { MAX_BELOW_ASK_TOLERANCE_PCT } from '#lib/salary/pay-fit.ts';
import { MAX_CORPUS_PICKS_PER_DAY } from '#lib/server/job/match-preferences.ts';
import { WORK_MODES } from '#lib/work-mode.ts';
import { error as httpError } from '@sveltejs/kit';

const trimmedString = (maxLen = 255) => z.string().trim().max(maxLen);

const requiredTrimmedString = (field: string, maxLen = 255) =>
	z.string().trim().min(1, `${field} is required`).max(maxLen);

const optionalTrimmedString = (maxLen = 255) => trimmedString(maxLen).optional().nullable();

const positiveInt = () => z.number().int().positive();

/**
 * An integer column, shaped the way the doors in front of it actually deliver
 * it rather than the way the column stores it.
 *
 * Both writers hand this a string. An `<input type="number">` posts "150", and
 * "" when the field was left blank; a model quotes its numbers whatever the
 * contract says. The number itself is made one step later, by
 * `coerceField('int', …)` in the write layer — it parses, strips separators,
 * rounds, and reads empty as "clear this column". So the only job here is to
 * not reject the string before it gets there, and to leave the reporting of a
 * genuinely unreadable value ("abc" is not a number) to the layer that can say
 * which value it was.
 *
 * A bare `z.number()` refused every side-project create the form could make,
 * blank stars or filled, and a `z.string().regex(/^\d+$/)` union refused only
 * the blank ones — which is the more confusing half, because leaving an
 * optional field alone is the one thing that cannot be wrong.
 */
const optionalInt = () => z.union([z.number(), z.string()]).optional().nullable();

const httpUrl = (field: string) =>
	z
		.string()
		.trim()
		.refine((val) => !val || val.startsWith('http'), { message: `${field} must be a valid URL` });

// Interview stories

export const interviewStoryCreateSchema = z.object({
	profile_id: positiveInt(),
	title: requiredTrimmedString('Title'),
	category: optionalTrimmedString(),
	situation: optionalTrimmedString(10000),
	task: optionalTrimmedString(10000),
	action: optionalTrimmedString(10000),
	result: optionalTrimmedString(10000),
	reflection: optionalTrimmedString(10000),
	// The role or project this story is about, when it is started from that
	// page. All optional and at most one of them means something: the route
	// checks the named row belongs to this profile before writing it.
	work_experience_project_id: positiveInt().optional(),
	side_project_id: positiveInt().optional(),
	work_experience_id: positiveInt().optional()
});

export const interviewStoryUpdateSchema = interviewStoryCreateSchema.extend({
	id: positiveInt()
});

/** What a story can be about: a role, a project in one, or a side project. */
export const STORY_SUBJECT_KINDS = [
	'work_experience',
	'work_experience_project',
	'side_project'
] as const;

/**
 * Link a story to a role or project, or (with a null kind) unlink it.
 * `project_id` is the id of the row `kind` names, a role's id included: the
 * name is older than the role link.
 */
export const interviewStoryLinkSchema = z.object({
	profile_id: positiveInt(),
	kind: z.enum(STORY_SUBJECT_KINDS).nullable(),
	project_id: positiveInt().nullable()
});

export const interviewStoryDeleteSchema = z.object({
	profile_id: positiveInt(),
	id: positiveInt()
});

export const interviewStoryReorderSchema = z.object({
	profile_id: positiveInt(),
	order: z.array(positiveInt())
});

// Cheat sheets

export const cheatSheetCreateSchema = z.object({
	profile_id: positiveInt(),
	title: requiredTrimmedString('Title'),
	content: optionalTrimmedString(50000)
});

export const cheatSheetUpdateSchema = cheatSheetCreateSchema.extend({
	id: positiveInt()
});

export const cheatSheetDeleteSchema = z.object({
	profile_id: positiveInt(),
	id: positiveInt()
});

export const cheatSheetReorderSchema = z.object({
	profile_id: positiveInt(),
	order: z.array(positiveInt())
});

/**
 * Reordering a profile section: the profile, and its rows in the order they
 * should end up.
 *
 * One schema, not one per section. There were three — languages, references and
 * certificates — and they were the same object under three names, which is what
 * happens when the endpoints they belong to are also the same file three times.
 */
export const profileReorderSchema = z.object({
	profile_id: positiveInt(),
	order: z.array(positiveInt())
});

// Tech skills

/**
 * Quick-add of a single skill, used by the "add this to my profile" flow on an
 * unmatched job skill. `category_id` is optional — the endpoint falls back to
 * the profile's first category (creating one if there are none) so the flow
 * never dead-ends on a profile that hasn't set categories up yet.
 */
export const techSkillQuickAddSchema = z.object({
	name: requiredTrimmedString('Skill name'),
	level: optionalTrimmedString(50),
	years_experience: positiveInt().max(80).optional().nullable(),
	category_id: positiveInt().optional().nullable(),
	/**
	 * A category to file the skill under by name, creating it if the profile
	 * has none like it. Takes precedence over `category_id`: naming one is the
	 * more specific request, and the alternative is making the applicant leave
	 * the job to go and create it on the skills page first.
	 */
	category_name: optionalTrimmedString(),
	/** Keep it for matching but off every resume/CV (the default here). */
	profile_only: z.boolean().default(true),
	/** Versions to show a held-back skill on anyway, from the outset. */
	versions: z.array(z.string().trim().max(255)).optional()
});

/**
 * Change a skill the profile already has.
 *
 * `show_on` is the one-click lift the documents tab sends — "all", or a single
 * version slug to whitelist. The remaining fields are the fuller edit offered
 * from a job page; they're all optional, so a caller sends only what changed.
 */
export const techSkillUpdateSchema = z.object({
	id: positiveInt(),
	show_on: optionalTrimmedString(),
	level: optionalTrimmedString(50),
	category_id: positiveInt().optional().nullable(),
	category_name: optionalTrimmedString(),
	/** Hold it back from every resume/CV, or stop doing so. */
	profile_only: z.boolean().optional(),
	/** The versions a held-back skill is shown on anyway, as a whole set. */
	versions: z.array(z.string().trim().max(255)).optional(),
	/**
	 * The base templates the skill appears on, as a whole set — the skills
	 * page's three Show-on switches, which each save themselves.
	 *
	 * Named for `setBaseTemplates` rather than after the switches' label, so it
	 * cannot be read as a typo for `show_on` above. The two say different
	 * things: `show_on` lifts a held-back skill onto somewhere, this one states
	 * where it is shown and where it is not, all three at once. Sending the
	 * whole set is what makes a switch unambiguous — an incremental "also show
	 * it here" has no single right answer against a positive whitelist.
	 */
	base_templates: z.array(z.string().trim().max(64)).optional()
});

// Job preferences

/** A place as the picker hands it over (`Place`, `#lib/data/places.ts`). */
export const placeSchema = z.object({
	id: z.number().int(),
	kind: z.enum(['city', 'admin', 'country', 'region']),
	name: z.string().min(1).max(200),
	label: z.string().min(1).max(400),
	country: z
		.string()
		.regex(/^[A-Z]{2}$/)
		.nullable(),
	countries: z.array(z.string().regex(/^[A-Z]{2}$/)).max(300),
	lat: z.number().min(-90).max(90).nullable(),
	lon: z.number().min(-180).max(180).nullable()
});

/** A preferred place: a place and how far from it a job may be (stored; read in Phase 4). */
export const preferredPlaceSchema = placeSchema.extend({
	radius_km: z.number().int().min(1).max(500).nullable().optional()
});

export const jobPreferencesSchema = z.object({
	profile_id: positiveInt(),
	job_types: z.array(z.string()).min(1, 'Please select at least one job type'),
	experience_levels: z.array(z.string()).optional().nullable(),
	work_location: z.array(z.string()).min(1, 'Please select at least one work location option'),
	locations: z.array(z.string()).optional().nullable(),
	places: z.array(preferredPlaceSchema).max(20).optional().nullable(),
	remote_only: z.boolean().optional(),
	hide_below_ask: z.boolean().optional(),
	below_ask_tolerance_pct: z.number().int().min(0).max(MAX_BELOW_ASK_TOLERANCE_PCT).optional(),
	corpus_picks_enabled: z.boolean().optional(),
	corpus_picks_per_day: z.number().int().min(1).max(MAX_CORPUS_PICKS_PER_DAY).optional(),
	remote_abroad: z.boolean().optional()
});

export const jobPreferencesPatchSchema = z.object({
	profile_id: positiveInt(),
	job_types: z.array(z.string()).min(1, 'Please select at least one job type').optional(),
	experience_levels: z.array(z.string()).optional().nullable(),
	work_location: z
		.array(z.string())
		.min(1, 'Please select at least one work location option')
		.optional(),
	locations: z.array(z.string()).optional().nullable(),
	places: z.array(preferredPlaceSchema).max(20).optional().nullable(),
	remote_only: z.boolean().optional(),
	hide_below_ask: z.boolean().optional(),
	below_ask_tolerance_pct: z.number().int().min(0).max(MAX_BELOW_ASK_TOLERANCE_PCT).optional(),
	corpus_picks_enabled: z.boolean().optional(),
	corpus_picks_per_day: z.number().int().min(1).max(MAX_CORPUS_PICKS_PER_DAY).optional(),
	remote_abroad: z.boolean().optional()
});

// Platform create

export const platformCreateSchema = z.object({
	url: requiredTrimmedString('URL', 2048),
	name: optionalTrimmedString(),
	loginPageUrl: optionalTrimmedString(2048)
});

// Platform credentials

// Only the username: the server stopped storing platform passwords and
// security answers on 2026-11-14 (migration 0111). A client still sending
// them gets them stripped, never stored.
export const platformCredentialsSchema = z.object({
	profileId: z.union([positiveInt(), z.string().regex(/^\d+$/).transform(Number)]),
	credentialId: z.union([positiveInt(), z.string().regex(/^\d+$/).transform(Number)]).optional(),
	username: optionalTrimmedString()
});

// Browser info

export const browserInfoSchema = z.object({
	force: z.boolean().optional(),
	browser_language: z.string().max(50).optional().nullable(),
	browser_timezone: z.string().max(100).optional().nullable()
});

// Job search update

const newCredentialSchema = z.object({
	username: requiredTrimmedString('Username')
});

const jobsPerRun = z
	.number()
	.int()
	.positive('max_jobs must be a positive integer')
	.max(MAX_JOBS_PER_RUN, `One run imports at most ${MAX_JOBS_PER_RUN} jobs`);

export const searchTaskUpdateSchema = z.object({
	note: trimmedString().max(500).optional().nullable(),
	search_url: httpUrl('search_url').optional().nullable(),
	search_term: z.string().max(500).optional().nullable(),
	search_location: z.string().max(500).optional().nullable(),
	search_places: z.array(preferredPlaceSchema).max(20).optional().nullable(),
	search_remote_anywhere: z.boolean().optional(),
	search_filters: z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional(),
	is_active: z.boolean().optional(),
	platform_id: z.union([z.null(), z.number().int()]).optional(),
	max_jobs: z
		.union([z.null(), jobsPerRun, z.string().regex(/^\d+$/).transform(Number).pipe(jobsPerRun)])
		.optional(),
	skip_existing: z.boolean().optional(),
	stop_after_duplicates: z
		.union([
			z.null(),
			z.number().int().min(1, 'stop_after_duplicates must be at least 1'),
			z
				.string()
				.regex(/^\d+$/)
				.transform(Number)
				.pipe(z.number().int().min(1, 'stop_after_duplicates must be at least 1'))
		])
		.optional(),
	skip_first: z
		.union([
			z.null(),
			z.number().int().min(1, 'skip_first must be at least 1'),
			z
				.string()
				.regex(/^\d+$/)
				.transform(Number)
				.pipe(z.number().int().min(1, 'skip_first must be at least 1'))
		])
		.optional(),
	new_credential: newCredentialSchema.optional(),
	/** ID of a `platform_credentials` row (user-wide). Null clears the
	 *  credential on the task. The endpoint resolves a per-profile
	 *  `platform_profiles` runtime row from this id. */
	platform_credential_id: z
		.union([z.null(), z.number().int(), z.string().regex(/^\d+$/).transform(Number)])
		.optional(),
	login_mode: z.enum(LOGIN_MODES).optional(),
	browser_provider: z.enum(TASK_BROWSER_PROVIDERS).optional().nullable(),
	sjsbrowser_api_key: z.union([z.null(), z.number().int()]).optional(),
	keep_minimized: z.boolean().optional(),
	schedule_interval_hours: z
		.union([
			z.null(),
			z
				.number()
				.int()
				.refine((n) => [24, 48, 72, 120, 168, 336].includes(n), {
					message: 'schedule_interval_hours must be 24, 48, 72, 120, 168, or 336'
				})
		])
		.optional(),
	schedule_preferred_hour: z.number().int().min(0).max(23).optional(),
	// Staff-only flag. The PATCH handler rejects this field for non-staff
	// callers so a hand-crafted request can't enable it.
	debug_screenshots: z.boolean().optional()
});

// Platform update

export const platformUpdateSchema = z
	.object({
		login_page_url: httpUrl('login_page_url').optional().nullable()
	})
	.refine((data) => Object.keys(data).length > 0, { message: 'No valid fields to update' });

// Profile update

export const profileUpdateSchema = z.object({
	name: requiredTrimmedString('Name').optional(),
	slug: trimmedString(50).optional().nullable(),
	title: optionalTrimmedString(),
	subtitle: optionalTrimmedString(),
	headline: optionalTrimmedString(),
	summary: optionalTrimmedString(10000),
	// Longer than the summary on purpose: this is the multi-paragraph bio a
	// profile site takes, and the cap is a sanity bound rather than a format.
	// Nothing here enforces a platform's own limit (LinkedIn's About is 2,600
	// characters) — that belongs to the wording the applicant keeps for it, not
	// to the column every wording is stored in.
	about_me_text: optionalTrimmedString(20000),
	looking_for_text: optionalTrimmedString(5000),
	email_address: optionalTrimmedString(),
	phone_number: optionalTrimmedString(),
	personal_website: optionalTrimmedString(),
	location: optionalTrimmedString(),
	// Picked from the gazetteer; null clears it.
	place: placeSchema.nullable().optional(),
	location_url: optionalTrimmedString(),
	location_timezone: optionalTrimmedString(),
	linkedin_profile: optionalTrimmedString(),
	github_profile: optionalTrimmedString(),
	stackoverflow_profile: optionalTrimmedString(),
	npm_profile: optionalTrimmedString(),
	pypi_profile: optionalTrimmedString(),
	country_code: optionalTrimmedString(10),
	// The applicant's own business, edited on the Business tab. Lengths are the
	// columns'; the activity description is a few sentences in a register, so
	// its cap is a sanity bound.
	company_name: optionalTrimmedString(),
	street_address: optionalTrimmedString(),
	postal_code: optionalTrimmedString(20),
	city: optionalTrimmedString(),
	vat_id: optionalTrimmedString(50),
	kvk_number: optionalTrimmedString(50),
	business_activities: optionalTrimmedString(5000),
	browser_language: optionalTrimmedString(50),
	browser_timezone: optionalTrimmedString(100),
	browser_country_code: z
		.string()
		.trim()
		.toUpperCase()
		.refine((val) => !val || /^[A-Z]{2}$/.test(val), {
			message: 'browser_country_code must be a 2-letter country code'
		})
		.optional()
		.nullable()
});

// Education update

export const educationUpdateSchema = z.object({
	institution: requiredTrimmedString('Institution').optional(),
	area: optionalTrimmedString(),
	study_type: optionalTrimmedString(),
	location: optionalTrimmedString(),
	url: optionalTrimmedString(2048),
	graduation_year: optionalInt(),
	start_date: z.string().optional().nullable(),
	end_date: z.string().optional().nullable(),
	summary: optionalTrimmedString(10000),
	tags: z.array(z.string()).optional().nullable(),
	// EQF 1-8, set by the applicant; null reads it from study_type.
	level: z.number().int().min(1).max(8).optional().nullable()
});

// Work experience update

/**
 * A featured card's own two lines (work-slides.ts): a sentence saying what the
 * work is, and a short line saying what came of it. Limits: featured-card.ts.
 */
const featuredCardFields = {
	featured_summary: optionalTrimmedString(FEATURED_SUMMARY_MAX),
	featured_result: optionalTrimmedString(FEATURED_RESULT_MAX)
};

export const workExperienceBasicSchema = z.object({
	section: z.literal('basic').optional(),
	name: requiredTrimmedString('Company name').optional(),
	position: requiredTrimmedString('Position').optional(),
	location: optionalTrimmedString(),
	work_mode: z.enum(WORK_MODES).optional().nullable(),
	website: optionalTrimmedString(2048),
	headline: optionalTrimmedString(255),
	/**
	 * The company blurb. The create form has always posted it and the detail
	 * page has never been able to change it, because this schema — which is what
	 * the detail page saves through — did not list it. Declared here so both
	 * doors write the same set of columns; whether the detail page grows an
	 * input for it is a UI question, not this one.
	 */
	description: optionalTrimmedString(10000),
	summary: optionalTrimmedString(10000),
	start_date: z.string().optional().nullable(),
	end_date: z.string().optional().nullable(),
	tags: z.array(z.string()).optional().nullable(),
	featured: z.boolean().optional(),
	...featuredCardFields
});

/**
 * The child collections, one row at a time.
 *
 * These replaced five whole-collection schemas — one per section, each holding
 * an array the detail page posted in full. That shape is what a Save button
 * needs and what auto-save cannot use, since the endpoint behind it reconciles
 * by deleting every row the payload does not mention. One row per request has no
 * such window, so the columns are declared per row here for `PROFILE_RESOURCES`
 * to hand to `validatePatch`.
 *
 * The parent is NAMED here rather than pointed at, the way a skill names its
 * category: `work_experience` is a role's label, resolved against the profile's
 * own roles. That is for the assistant, which cannot produce a row id it was
 * never told. A UI holds the id and sends it instead — `resolveParent` takes
 * either, and the id is not one of these fields because it is not a column this
 * section owns.
 *
 * Identity fields are `.optional()` for the reason every schema here has them
 * so: a partial patch may leave them out, and telling "not mentioned" from
 * "cleared" is `resource.required`'s job, not the schema's.
 */
export const workExperienceProjectBasicSchema = z.object({
	name: requiredTrimmedString('Project name').optional(),
	work_experience: requiredTrimmedString('Work experience').optional(),
	project_role: optionalTrimmedString(),
	url: optionalTrimmedString(2048),
	repo_url: optionalTrimmedString(),
	start_date: z.string().optional().nullable(),
	end_date: z.string().optional().nullable(),
	summary: optionalTrimmedString(10000),
	description: optionalTrimmedString(10000),
	outcome: optionalTrimmedString(10000),
	tags: z.array(z.string()).optional().nullable(),
	featured: z.boolean().optional(),
	...featuredCardFields
});

export const workExperienceAchievementBasicSchema = z.object({
	description: requiredTrimmedString('Achievement', 255).optional(),
	work_experience: requiredTrimmedString('Work experience').optional(),
	fa_icon: optionalTrimmedString(100),
	tags: z.array(z.string()).optional().nullable()
});

export const workExperienceTechnologyBasicSchema = z.object({
	name: requiredTrimmedString('Technology name').optional(),
	work_experience: requiredTrimmedString('Work experience').optional(),
	tags: z.array(z.string()).optional().nullable()
});

export const workExperienceProjectTechnologyBasicSchema = z.object({
	name: requiredTrimmedString('Technology name').optional(),
	work_experience_project: requiredTrimmedString('Project').optional(),
	tags: z.array(z.string()).optional().nullable()
});

export const sideProjectAchievementBasicSchema = z.object({
	description: requiredTrimmedString('Achievement', 255).optional(),
	side_project: requiredTrimmedString('Side project').optional()
});

export const sideProjectTechnologyBasicSchema = z.object({
	name: requiredTrimmedString('Technology name').optional(),
	side_project: requiredTrimmedString('Side project').optional(),
	tags: z.array(z.string()).optional().nullable()
});

// Side project update

export const sideProjectBasicSchema = z.object({
	section: z.literal('basic').optional(),
	name: requiredTrimmedString('Project name').optional(),
	project_role: optionalTrimmedString(),
	url: optionalTrimmedString(2048),
	repo_url: optionalTrimmedString(),
	summary: optionalTrimmedString(10000),
	description: optionalTrimmedString(10000),
	outcome: optionalTrimmedString(10000),
	stars: optionalInt(),
	start_date: z.string().optional().nullable(),
	end_date: z.string().optional().nullable(),
	tags: z.array(z.string()).optional().nullable(),
	featured: z.boolean().optional(),
	...featuredCardFields
});

/*
 * The four sections that had no schema.
 *
 * Languages, references, certificates and highlights were validated inline in
 * their form actions and nowhere else, because nothing but a form ever wrote
 * them. Now that every writer goes through the profile write layer they need
 * the same declared contract as the sections that already had one — same
 * shape, same optionality rule: a field may be omitted (leave it alone) but not
 * present-and-empty when it is the row's identity.
 */

export const languageBasicSchema = z.object({
	name: requiredTrimmedString('Language name').optional(),
	language_code: optionalTrimmedString(10),
	proficiency: optionalTrimmedString(50)
});

export const referenceBasicSchema = z.object({
	author: requiredTrimmedString('Author name').optional(),
	author_position: optionalTrimmedString(),
	author_email: optionalTrimmedString(),
	author_phone: optionalTrimmedString(50),
	text: optionalTrimmedString(10000)
});

export const certificateBasicSchema = z.object({
	name: requiredTrimmedString('Certificate name').optional(),
	issuer: optionalTrimmedString(),
	date: z.string().optional().nullable(),
	expiry_date: z.string().optional().nullable(),
	credential_id: optionalTrimmedString(),
	url: optionalTrimmedString(2048),
	tags: z.array(z.string()).optional().nullable()
});

export const certificateSkillBasicSchema = z.object({
	name: requiredTrimmedString('Skill name').optional(),
	certificate: requiredTrimmedString('Certificate').optional()
});

export const highlightBasicSchema = z.object({
	text: requiredTrimmedString('Highlight text').optional(),
	icon_name: optionalTrimmedString(100),
	// Which list the row is in; the section's `allowed` names the kinds.
	type: optionalTrimmedString(50)
});

/**
 * A skill category — the group a skill is filed under, and a row of its own.
 *
 * Separate from `techSkillQuickAddSchema` above, which is the job page's
 * "add this to my profile" popover and carries that flow's own concerns
 * (`profile_only`, a category named or created on the fly). This one is the
 * section shape the write layer validates every category patch against.
 */
export const techSkillCategoryBasicSchema = z.object({
	name: requiredTrimmedString('Category name').optional(),
	note: optionalTrimmedString(2000),
	fa_icon: optionalTrimmedString(100),
	tags: z.array(z.string()).optional().nullable()
});

/**
 * One skill.
 *
 * `category` is the parent named rather than its id: it is what a person says
 * and what a model can produce, and the write layer resolves it against the
 * profile's own categories. See `PROFILE_RESOURCES.skill.owner` — a skill is
 * the one section whose rows hang off another row rather than off the profile.
 *
 * `years_experience` follows `graduation_year` in taking a numeric string as
 * well as a number: the schema runs BEFORE the shared coercion, so a form post
 * or a model that quotes its numbers would otherwise be rejected before
 * anything got the chance to clean it up.
 */
export const techSkillBasicSchema = z.object({
	name: requiredTrimmedString('Skill name').optional(),
	category: requiredTrimmedString('Category').optional(),
	level: optionalTrimmedString(50),
	years_experience: optionalInt(),
	tags: z.array(z.string()).optional().nullable()
});

// Shared validation helper

/**
 * Parse and validate request body. Throws SvelteKit error(400) on failure.
 * Use in routes that throw errors (error() pattern).
 */
export function parseBody<T>(schema: z.ZodSchema<T>, data: unknown): T {
	const result = schema.safeParse(data);
	if (!result.success) {
		httpError(400, formatZodError(result.error));
	}
	return result.data;
}

// --- Text drafts ---

/** What is typed on a text's page, saved as it is typed (server/texts/text-drafts.ts). */
export const textDraftSchema = z.object({
	content: z
		.string()
		.min(1)
		.max(200_000)
		.refine((text) => !text.includes('\0'), 'Postgres cannot store a NUL character'),
	/** -1 is the text from before there were versions (`textTimeline`). */
	baseVersionId: z.int32().min(-1).nullable(),
	/** The draft this replaces; null when the page knows of none. */
	revision: z.uuid().nullable()
});

export const textDraftDiscardSchema = z.object({ revision: z.uuid() });

// --- AI generation schemas ---

/**
 * Body of the two "start an AI turn" endpoints. `instructions` is the
 * applicant's own brief for this turn, typed in the editor's composer; absent
 * or blank runs the prompt exactly as it did before briefs existed.
 */
export const letterGenerateSchema = z.object({
	instructions: z.string().trim().max(5000).optional(),
	mode: z.enum(['generate', 'advice', 'review', 'auto']).optional().default('generate')
});

export const questionGenerateSchema = z.object({
	instructions: z.string().trim().max(5000).optional(),
	mode: z.enum(['generate', 'advice', 'review', 'auto']).optional().default('generate')
});

/** Body of the STAR-story "start an AI turn" endpoint (see questionGenerateSchema). */
export const storyGenerateSchema = z.object({
	instructions: z.string().trim().max(5000).optional(),
	mode: z.enum(['generate', 'advice', 'review', 'auto']).optional().default('generate')
});

/** Body of the cheat-sheet "start an AI turn" endpoint (see storyGenerateSchema). */
export const cheatSheetGenerateSchema = z.object({
	instructions: z.string().trim().max(5000).optional(),
	mode: z.enum(['generate', 'advice', 'review', 'auto']).optional().default('generate')
});

export const postGenerateSchema = z.object({
	instructions: z.string().trim().max(5000).optional(),
	mode: z.enum(['generate', 'advice', 'review', 'auto']).optional().default('auto')
});

export const followupRequestSchema = z.object({
	followupRequest: requiredTrimmedString('Follow-up request', 5000),
	includeOriginalContext: z.boolean().optional().default(false),
	updateContent: z.boolean().optional().default(false),
	// `review` and `apply_advice` are editor steps: see FollowupMode.
	mode: z.enum(['feedback', 'review', 'apply_advice']).optional(),
	replaceVersionId: z.number().int().positive().optional(),
	/** With `replaceVersionId`: the last entry the page showed. Nothing after it is removed. */
	lastShownId: z.number().int().optional()
});

// Personal AI agent chat

export const agentChatSchema = z.object({
	profile_id: positiveInt(),
	// Existing thread to append to; omitted/null starts a new conversation.
	conversation_id: positiveInt().optional().nullable(),
	// The user's newest message. Prior turns are loaded server-side from the
	// conversation, so the client only sends what's new.
	message: z.string().trim().min(1).max(8000),
	// Where the user is, so the server can assemble the context for that page.
	// Only the route id and its params — the page's *data* is resolved server-side
	// from these, never taken from the client.
	route: trimmedString(200).optional().nullable(),
	routeParams: z.record(z.string(), z.string()).optional().nullable(),
	// What the client saw pasted or dropped into the message, so the gate that
	// may log an entry without a click can tell the applicant's own words from a
	// pasted document's (ai-chat/direct-writes.ts). Absent from a client that does
	// not send it, and a turn without it is never written directly. Bounded like
	// the message, and the client caps it the same way.
	pasted: z.array(z.string().max(8000)).max(50).optional()
});

/**
 * Format Zod error into a human-readable message.
 */
export function formatZodError(error: z.ZodError): string {
	return error.issues
		.map((e) => {
			const path = e.path.join('.');
			return path ? `${path}: ${e.message}` : e.message;
		})
		.join('; ');
}
