/**
 * What the profile export carries, column by column.
 *
 * Each table the export reads has one list here naming EVERY column it has:
 * `true` is carried in the payload, `false` is left out, with the reason beside
 * it. Each list is checked against its table, so a column added to the schema
 * fails the type check here until someone decides which it is.
 *
 * The lists used to be written inline in the export's query, and nothing
 * compared them with the tables. A column added after its list was written was
 * read by no export and restored by no import, demo copies included: a role's
 * headline and company blurb, every skill's and skill group's tags (so a
 * restored profile printed every skill on every version), a group's note, a
 * role project's repo link, a highlight's icon and type, and the profile's
 * country (all found 2026-11-03).
 *
 * The lists are also the query's `columns`: when a list mixes both, Drizzle
 * reads only the `true` ones. What the type check cannot see is the two
 * hand-written steps after the query, the mapping that writes the payload and
 * the importer that writes the rows. export-round-trip.test.ts checks those,
 * from these same lists.
 *
 * Two kinds of `false` need no reason each. `id` and a parent key: the import
 * makes new rows, and a payload names a parent by its position, never its id.
 * An `id` read anyway is marked: something numbers the payload by it (the
 * translation overlay, or the uploaded documents) and the mapping drops it.
 * A relation read only for a stable name, the skill type's slug or an extended
 * version's, is a lookup rather than something carried, and is not listed.
 */
import type {
	agent_conversations,
	agent_message_proposals,
	agent_messages,
	application_letters,
	application_people,
	application_questions,
	application_records,
	application_status_log,
	applications,
	certificate_skills,
	certificates,
	cheat_sheet_versions,
	cheat_sheets,
	education,
	highlights,
	jobs,
	languages,
	letter_versions,
	media_items,
	media_presets,
	media_renditions,
	people,
	post_versions,
	posts,
	profile_field_variants,
	profile_version_overrides,
	profile_version_skill_words,
	profile_versions,
	profiles,
	project_stories,
	question_versions,
	references,
	related_links,
	side_project_achievements,
	side_project_technologies,
	side_projects,
	story_versions,
	tech_skill_categories,
	tech_skills,
	work_experience_achievements,
	work_experience_project_technologies,
	work_experience_projects,
	work_experience_technologies,
	work_experiences
} from '#lib/server/db/schema.ts';

/** Every column of a table, each marked carried or left out. */
type Decided<T extends { $inferSelect: object }> = Record<keyof T['$inferSelect'], boolean>;

/** When a row was made and last changed: the importing side's own. */
const STAMPS = { date_created: false, date_updated: false } as const;

export const PROFILE_COLUMNS = {
	...STAMPS,
	id: false,
	// The importing account's own: whose it is, where it sits in their list of
	// profiles, and whether it is their default.
	user_id: false,
	sort: false,
	is_default: false,
	name: true,
	title: true,
	subtitle: true,
	headline: true,
	summary: true,
	about_me_text: true,
	looking_for_text: true,
	core_stack: true,
	nationality: true,
	location: true,
	location_url: true,
	location_timezone: true,
	country_code: true,
	place: true,
	phone_number: true,
	email_address: true,
	personal_website: true,
	linkedin_profile: true,
	github_profile: true,
	other_profiles: true,
	signal_profile: true,
	whatsapp_number: true,
	telegram_username: true,
	meta_image_url: true,
	// A media library rendition, by its source id: the import maps it to the
	// rendition it makes from the archive's library (import-media-library.ts).
	profile_photo_id: true,
	dev_start_year: true,
	python_js_start_year: true,
	remote_start_year: true,
	company_name: true,
	street_address: true,
	postal_code: true,
	city: true,
	vat_id: true,
	kvk_number: true,
	business_activities: true,
	// Read for the record; the import makes a slug of its own that is free.
	slug: true,
	// What is published. An imported profile publishes nothing until its owner
	// says so, and these name versions and themes by ids the import does not keep.
	public_cv_version_id: false,
	public_resume_version_id: false,
	base_cv_version_id: false,
	base_resume_version_id: false,
	public_portfolio_version_id: false,
	public_portfolio_theme_id: false,
	// The uploaded CV the profile was first read from: a file, and the payload
	// carries no files of that kind.
	source_cv: false,
	// The browser this account imports jobs with, and those pages' layout:
	// the device's, not the profile's.
	browser_user_agent: false,
	browser_language: false,
	browser_timezone: false,
	ui_preferences: false,
	// Salary Prep: the full export carries these (export-full.ts).
	salary_employed: false,
	salary_freelance: false,
	salary_adjustments: false,
	// The email digest: the settings export carries these (settings-export.ts),
	// all but when the last one went out, which is this instance's own.
	email_digest_enabled: false,
	email_digest_frequency_days: false,
	email_digest_min_score: false,
	email_digest_preferred_hour: false,
	email_digest_send_to: false,
	email_digest_last_sent_at: false,
	// Bookkeeping for the Resumes & CVs page: the stored PDFs it compares against
	// do not travel in an export either.
	printed_updated: false
} as const satisfies Decided<typeof profiles>;

export const VERSION_COLUMNS = {
	...STAMPS,
	id: false,
	profile_id: false,
	status: true,
	sort: true,
	slug: true,
	name: true,
	toggles: true,
	// Nothing reads or writes it.
	preview_links: false,
	// The export takes library versions only, whose application_id is null.
	application_id: false
} as const satisfies Decided<typeof profile_versions>;

export const HIGHLIGHT_COLUMNS = {
	...STAMPS,
	id: false,
	profile_id: false,
	status: true,
	sort: true,
	text: true,
	type: true,
	fa_icon: true,
	icon_name: true
} as const satisfies Decided<typeof highlights>;

export const SKILL_CATEGORY_COLUMNS = {
	...STAMPS,
	// Numbers the translation overlay.
	id: true,
	profile_id: false,
	status: true,
	sort: true,
	name: true,
	note: true,
	fa_icon: true,
	tags: true
} as const satisfies Decided<typeof tech_skill_categories>;

export const SKILL_COLUMNS = {
	...STAMPS,
	// Numbers what a version made for one job says about this skill, for a
	// same-database copy (`entity-map.ts`). Not written to the payload.
	id: true,
	category_id: false,
	status: true,
	sort: true,
	name: true,
	level: true,
	years_experience: true,
	tags: true,
	// Carried as the type's slug (`tech_type`): instances number types apart.
	tech_type_id: false,
	// An id in this instance's shared skill vocabulary, which another instance
	// numbers differently. A skill without one works as it always did.
	concept_id: false
} as const satisfies Decided<typeof tech_skills>;

export const ROLE_COLUMNS = {
	...STAMPS,
	// Numbers the uploaded documents and the translation overlay.
	id: true,
	profile_id: false,
	name: true,
	position: true,
	location: true,
	work_mode: true,
	website: true,
	headline: true,
	description: true,
	summary: true,
	start_date: true,
	end_date: true,
	status: true,
	sort: true,
	tags: true,
	featured: true,
	featured_sort: true,
	featured_summary: true,
	featured_result: true,
	// Renditions by source id, mapped on import like `profile_photo_id`.
	logo_id: true,
	banner_id: true
} as const satisfies Decided<typeof work_experiences>;

export const ROLE_ACHIEVEMENT_COLUMNS = {
	...STAMPS,
	// Numbers the translation overlay.
	id: true,
	work_experience_id: false,
	status: true,
	sort: true,
	description: true,
	fa_icon: true,
	tags: true
} as const satisfies Decided<typeof work_experience_achievements>;

export const ROLE_TECHNOLOGY_COLUMNS = {
	...STAMPS,
	// As a skill's id: read for a same-database copy, not written to the payload.
	id: true,
	work_experience_id: false,
	status: true,
	sort: true,
	name: true,
	tags: true
} as const satisfies Decided<typeof work_experience_technologies>;

export const ROLE_PROJECT_COLUMNS = {
	...STAMPS,
	// Numbers the uploaded documents and the translation overlay.
	id: true,
	work_experience_id: false,
	status: true,
	sort: true,
	name: true,
	project_role: true,
	url: true,
	repo_url: true,
	start_date: true,
	end_date: true,
	summary: true,
	description: true,
	outcome: true,
	tags: true,
	featured: true,
	featured_sort: true,
	featured_summary: true,
	featured_result: true,
	// A rendition by source id, mapped on import like `profile_photo_id`. Its
	// screenshots are `project_images`, exported as the project's `images`.
	logo_id: true
} as const satisfies Decided<typeof work_experience_projects>;

/**
 * A role's or project's related links, carried under whichever entry they
 * belong to; the import names the parent by position like any child row.
 */
export const RELATED_LINK_COLUMNS = {
	...STAMPS,
	id: false,
	profile_id: false,
	work_experience_id: false,
	work_experience_project_id: false,
	side_project_id: false,
	sort: true,
	url: true,
	note: true
} as const satisfies Decided<typeof related_links>;

export const ROLE_PROJECT_TECHNOLOGY_COLUMNS = {
	...STAMPS,
	id: false,
	work_experience_project_id: false,
	sort: true,
	name: true,
	tags: true
} as const satisfies Decided<typeof work_experience_project_technologies>;

export const SIDE_PROJECT_COLUMNS = {
	...STAMPS,
	// Numbers the uploaded documents and the translation overlay.
	id: true,
	profile_id: false,
	status: true,
	sort: true,
	name: true,
	project_role: true,
	url: true,
	repo_url: true,
	stars: true,
	summary: true,
	description: true,
	outcome: true,
	start_date: true,
	end_date: true,
	tags: true,
	featured: true,
	featured_sort: true,
	featured_summary: true,
	featured_result: true,
	// A rendition by source id, mapped on import like `profile_photo_id`. Its
	// screenshots are `project_images`, exported as the project's `images`.
	logo_id: true
} as const satisfies Decided<typeof side_projects>;

export const SIDE_PROJECT_ACHIEVEMENT_COLUMNS = {
	...STAMPS,
	// Numbers the translation overlay.
	id: true,
	side_project_id: false,
	sort: true,
	description: true
} as const satisfies Decided<typeof side_project_achievements>;

export const SIDE_PROJECT_TECHNOLOGY_COLUMNS = {
	...STAMPS,
	id: false,
	side_project_id: false,
	sort: true,
	name: true,
	tags: true
} as const satisfies Decided<typeof side_project_technologies>;

export const EDUCATION_COLUMNS = {
	...STAMPS,
	// Numbers the translation overlay.
	id: true,
	profile_id: false,
	status: true,
	sort: true,
	institution: true,
	area: true,
	study_type: true,
	location: true,
	url: true,
	graduation_year: true,
	start_date: true,
	end_date: true,
	summary: true,
	tags: true,
	// The applicant's own correction of the level read from `study_type`.
	level: true,
	// Renditions by source id, mapped on import like `profile_photo_id`.
	logo_id: true,
	banner_id: true
} as const satisfies Decided<typeof education>;

export const LANGUAGE_COLUMNS = {
	...STAMPS,
	// Numbers the translation overlay.
	id: true,
	profile_id: false,
	status: true,
	sort: true,
	name: true,
	language_code: true,
	proficiency: true
} as const satisfies Decided<typeof languages>;

export const FIELD_VARIANT_COLUMNS = {
	...STAMPS,
	// Numbers the translation overlay.
	id: true,
	profile_id: false,
	// Carried as the row's position in the payload, the target a translation
	// uses (exportFieldVariants).
	entity_type: true,
	entity_id: true,
	field: true,
	label: true,
	value: true,
	note: true,
	sort: true,
	// Null on these: text written for one version goes with that version
	// (VERSION_TEXT_COLUMNS).
	version_id: false
} as const satisfies Decided<typeof profile_field_variants>;

export const REFERENCE_COLUMNS = {
	...STAMPS,
	// Numbers the translation overlay.
	id: true,
	profile_id: false,
	status: true,
	sort: true,
	author: true,
	author_position: true,
	author_email: true,
	author_phone: true,
	text: true
} as const satisfies Decided<typeof references>;

export const CERTIFICATE_COLUMNS = {
	...STAMPS,
	id: false,
	profile_id: false,
	status: true,
	sort: true,
	name: true,
	issuer: true,
	date: true,
	expiry_date: true,
	credential_id: true,
	url: true,
	tags: true,
	// The uploaded certificate. The payload carries no such files, and an id
	// here could point a certificate at anybody's file; an overwrite keeps each
	// row's file by the certificate's name (certificate-file.ts).
	file_id: false
} as const satisfies Decided<typeof certificates>;

export const CERTIFICATE_SKILL_COLUMNS = {
	...STAMPS,
	id: false,
	certificate_id: false,
	sort: true,
	name: true
} as const satisfies Decided<typeof certificate_skills>;

// --- Media library (export-media-library.ts) ---
//
// Carried only when the archive carries media, since an item is nothing
// without its original. Each row keeps its source `id`, because renditions name
// their item, slots name their rendition and a new version names the one it
// replaces by it; the import maps every one to the id it makes.

export const MEDIA_ITEM_COLUMNS = {
	date_created: true,
	// Numbers the library: renditions and `replaces_id` refer to it.
	id: true,
	profile_id: false,
	kind: true,
	label: true,
	// The original travels as bytes in the archive, at the item's `archivePath`.
	file_id: false,
	width: true,
	height: true,
	format: true,
	has_alpha: true,
	orientation: true,
	replaces_id: true,
	// Carried as the template's kind and slug: a template id is this database's.
	template_id: false
} as const satisfies Decided<typeof media_items>;

export const MEDIA_PRESET_COLUMNS = {
	date_created: false,
	// Numbers the profile's own presets, which renditions refer to.
	id: true,
	profile_id: false,
	// Only a profile's own presets travel, and they have no key; a shared one is
	// named by its key on the rendition instead.
	key: false,
	platform: true,
	slot: true,
	kind: true,
	width: true,
	height: true,
	formats: true,
	max_bytes: true,
	mask: true,
	safe_zone: true,
	note: true,
	source_url: true,
	verified_on: true,
	sort: true
} as const satisfies Decided<typeof media_presets>;

export const MEDIA_RENDITION_COLUMNS = {
	date_created: true,
	// Numbers the renditions: slots and application records refer to them.
	id: true,
	item_id: true,
	// Carried as `preset`: a shared preset's key, or an own preset's source id.
	preset_id: true,
	crop_x: true,
	crop_y: true,
	crop_w: true,
	crop_h: true,
	width: true,
	height: true,
	format: true,
	quality: true,
	// The drawn bytes travel in the archive, at the rendition's `archivePath`.
	file_id: false
} as const satisfies Decided<typeof media_renditions>;

/**
 * A blog post, in the full-account export (export-full.ts). Read whole except
 * what names this instance's rows; the import writes every post back as a
 * draft, because an imported profile publishes nothing until its owner says
 * so (see PROFILE_COLUMNS).
 */
export const POST_COLUMNS = {
	date_created: true,
	date_updated: false,
	id: false,
	profile_id: false,
	slug: true,
	title: true,
	summary: true,
	content: true,
	// Read so the import can keep a post's first publication date; it never
	// comes back published (see above).
	status: true,
	published_at: true,
	// An admin's takedown on this instance, not the post's own.
	takedown_reason: false,
	takedown_at: false,
	// A media library rendition, by its source id, mapped like a profile photo.
	cover_id: true,
	canonical_url: true,
	indexable: true,
	featured: true,
	language: true,
	// What the post is about, by ids the import does not keep; the stories
	// these hang off travel without theirs too.
	work_experience_id: false,
	work_experience_project_id: false,
	side_project_id: false,
	story_id: false,
	// The live AI thread: this instance's chat rows.
	ai_chat_id: false,
	ai_chat_response: false
} as const satisfies Decided<typeof posts>;

/*
 * The rest of an account, in the full-account export (export-account-work.ts):
 * applications with everything filed under them, the texts of interview
 * preparation, and the conversations with the assistant.
 *
 * These lists work differently from the ones above in one way. The payload
 * names each carried column by the column's own name, and both directions go
 * through the list (`carried` and `restored` in export-rows.ts), so there is
 * no hand-written mapping for a column to fall out of. Until 2026-12-06 that
 * mapping existed and carried an application as a status, a date and its
 * letters: the timeline, the stage history, the interview rounds, the versions
 * made for a job and every text's history stayed behind, in a file offered as
 * the whole account.
 */

/**
 * A job: the posting as it was read, so an application that moves to another
 * instance still has what was asked for, and the CVs, cheat sheets and
 * interview prep made from it still have their source. The import never
 * writes these over a posting it finds there (import-jobs.ts).
 */
export const JOB_COLUMNS = {
	...STAMPS,
	id: false,
	status: true,
	source_url: true,
	title: true,
	company: true,
	job_description: true,
	job_poster: true,
	company_description: true,
	date_posted: true,
	closes_on: true,
	salary_min: true,
	salary_max: true,
	salary_currency: true,
	salary_period: true,
	salary_duration_weeks: true,
	office_location: true,
	region: true,
	job_types: true,
	experience_levels: true,
	work_location: true,
	skills_required: true,
	skills_preferred: true,
	responsibilities: true,
	soft_skills: true,
	// Travels by the platform's name (`platform`), looked up on the other side.
	job_platform_id: false,
	// For the imports of this instance, which read the sites.
	other_posting_keys: false,
	// The import marks every job it makes as one, whoever made the original:
	// a row from a file is the account's own and never a live scrape.
	created_manually: false,
	// This instance's bookkeeping of reading the page: its errors, counts,
	// the model call that read it and the page text itself. The description
	// is what was read from the page.
	import_error: false,
	last_scraped: false,
	scrape_count: false,
	rescrape_status: false,
	rescrape_message: false,
	source_html_stripped: false,
	ai_chat_extraction: false,
	// Written from the description on demand, and again on the other side.
	description_compact: false,
	description_compact_hash: false,
	description_compact_status: false,
	// The same: read from the posting when it is next matched.
	requirements: false,
	requirements_hash: false,
	requirements_status: false
} as const satisfies Decided<typeof jobs>;

/**
 * An application. Its job travels beside it as `job` (JOB_COLUMNS), and as a
 * title, a company and an address the way it always has, for an importer
 * written before the job did.
 */
export const APPLICATION_COLUMNS = {
	id: false,
	profile_id: false,
	job_id: false,
	date_created: true,
	date_updated: false,
	status: true,
	status_step: true,
	application_sent_date: true,
	application_seen_date: true,
	discontinued_reason: true,
	discontinued_note: true,
	snoozed_until: true,
	snooze_reason: true,
	salary_expectation: true,
	salary_currency: true,
	salary_period: true,
	interview_rounds: true,
	anonymous: true,
	// What was sent: the words, and beside them the file itself, which the
	// archive carries as `cv_sent_file`.
	cv_sent_through: true,
	cv_type_sent: true,
	cv_version_sent: true,
	cv_template_sent: true,
	cv_locale_sent: true,
	cv_file_sent_id: false,
	// Written by a model from the timeline. Carried for reading and never
	// imported (APPLICATION_DERIVED): the import brings the timeline back, and
	// these are written again from it.
	context_summary: true,
	offer_terms: true,
	context_details: true,
	context_summary_hash: false,
	context_summary_at: false
} as const satisfies Decided<typeof applications>;

/** Carried for the reader, written again from the timeline on this side. */
export const APPLICATION_DERIVED = ['context_summary', 'offer_terms', 'context_details'] as const;

export const APPLICATION_LETTER_COLUMNS = {
	...STAMPS,
	id: false,
	application_id: false,
	sort: true,
	letter_type: true,
	title: true,
	content: true,
	// The live AI thread: this instance's chat rows.
	ai_chat_id: false,
	ai_chat_response: false,
	// An email's links to Activity entries: this instance's row ids. They travel
	// as positions in the timeline instead (`reply_to_entry`, `sent_entry`), the
	// way an entry names its stage move, and the import points them at the
	// entries it made.
	reply_to_record_id: false,
	sent_record_id: false
} as const satisfies Decided<typeof application_letters>;

export const APPLICATION_QUESTION_COLUMNS = {
	...STAMPS,
	id: false,
	application_id: false,
	sort: true,
	question: true,
	answer: true,
	ai_chat_id: false,
	ai_chat_response: false
} as const satisfies Decided<typeof application_questions>;

/** A move from one stage to the next. */
export const STAGE_MOVE_COLUMNS = {
	id: false,
	application: false,
	date_created: true,
	from_status: true,
	to_status: true,
	description: true,
	step: true,
	action: true,
	action_date: true
} as const satisfies Decided<typeof application_status_log>;

/** An entry on an application's timeline. */
export const TIMELINE_ENTRY_COLUMNS = {
	id: false,
	application_id: false,
	date_created: true,
	date_updated: true,
	record_type: true,
	title: true,
	content: true,
	event_date: true,
	step: true,
	sort: true,
	contacts: true,
	// Where an entry came from (a forwarded email's sender and date, say).
	source_meta: true,
	// The move it was written at, by its position in `stage_history`.
	status_log: false,
	// The attached file, which the archive carries as `attachment`.
	file_id: false,
	// Whether the file's text was read into `content`. The import keeps a
	// finished state and starts anything else again.
	extraction_status: true,
	extraction_error: false,
	date_extracted: false,
	// A model's short reading of the entry: carried for reading, written again
	// on this side (TIMELINE_ENTRY_DERIVED).
	digest: true,
	digest_hash: false,
	digest_at: false,
	// When its title, kind, date and contacts were last read from its text.
	// Carried, so an entry already read is not read again and its edited title
	// written over (record-derivation.ts compares this with date_updated).
	derived_at: true
} as const satisfies Decided<typeof application_records>;

export const TIMELINE_ENTRY_DERIVED = ['digest'] as const;

/**
 * A person on an application. Carried under each application they are on, and
 * made once again on import (import-account-work.ts, `importPeople`).
 */
export const PERSON_COLUMNS = {
	...STAMPS,
	id: false,
	profile_id: false,
	name: true,
	organisation: true,
	job_title: true,
	email: true,
	phone: true,
	links: true,
	note: true
} as const satisfies Decided<typeof people>;

/** What a person is on one application. */
export const APPLICATION_PERSON_COLUMNS = {
	id: false,
	application_id: false,
	person_id: false,
	role: true,
	// Their place on the card is their place in the payload's list.
	sort: false,
	date_created: false
} as const satisfies Decided<typeof application_people>;

/**
 * An earlier version of a text. The five history tables share these columns,
 * so one list is held to all five.
 */
const TEXT_VERSION = {
	id: false,
	date_created: true,
	content: true,
	source: true,
	ai_feedback: true,
	user_request: true,
	// The model call behind a version: this instance's chat rows.
	ai_chat: false
} as const;
/** What a letter's and an answer's versions have besides: their marks. */
const VERSION_MARK = {
	final: true,
	was_final: true,
	sent_on: true,
	waiting: true,
	undecided: true
} as const;
export const LETTER_VERSION_COLUMNS = {
	...TEXT_VERSION,
	...VERSION_MARK,
	letter: false
} as const satisfies Decided<typeof letter_versions>;
export const QUESTION_VERSION_COLUMNS = {
	...TEXT_VERSION,
	...VERSION_MARK,
	question: false
} as const satisfies Decided<typeof question_versions>;
export const STORY_VERSION_COLUMNS = {
	...TEXT_VERSION,
	story: false
} as const satisfies Decided<typeof story_versions>;
export const CHEAT_SHEET_VERSION_COLUMNS = {
	...TEXT_VERSION,
	cheat_sheet: false
} as const satisfies Decided<typeof cheat_sheet_versions>;
export const POST_VERSION_COLUMNS = {
	...TEXT_VERSION,
	post: false
} as const satisfies Decided<typeof post_versions>;

export const STORY_COLUMNS = {
	...STAMPS,
	id: false,
	profile_id: false,
	sort: true,
	title: true,
	situation: true,
	task: true,
	action: true,
	result: true,
	reflection: true,
	category: true,
	// The role or project a story is about, by its position in the profile (`about`).
	work_experience_project_id: false,
	side_project_id: false,
	work_experience_id: false,
	ai_chat_id: false,
	ai_chat_response: false
} as const satisfies Decided<typeof project_stories>;

export const CHEAT_SHEET_COLUMNS = {
	...STAMPS,
	id: false,
	profile_id: false,
	sort: true,
	title: true,
	content: true,
	ai_chat_id: false,
	ai_chat_response: false
} as const satisfies Decided<typeof cheat_sheets>;

/** What a version made for one job decided about one row of the profile. */
export const VERSION_DECISION_COLUMNS = {
	...STAMPS,
	id: false,
	version_id: false,
	// The row, by its position in the profile (`target`).
	entity_type: false,
	entity_id: false,
	action: true,
	sort: true,
	reason: true,
	source: true
} as const satisfies Decided<typeof profile_version_overrides>;

/** Text written for one version alone, in the table of the profile's wordings. */
export const VERSION_TEXT_COLUMNS = {
	...STAMPS,
	id: false,
	profile_id: false,
	version_id: false,
	// The row whose field it is, by its position in the profile (`target`).
	entity_type: false,
	entity_id: false,
	field: true,
	label: true,
	value: true,
	note: true,
	sort: true
} as const satisfies Decided<typeof profile_field_variants>;

/** A word the job uses for a skill, added to one group of one version. */
export const VERSION_SKILL_WORD_COLUMNS = {
	...STAMPS,
	id: false,
	version_id: false,
	name: true,
	reason: true,
	// The group, and the skill it sits before, by position.
	category_id: false,
	before_skill_id: false
} as const satisfies Decided<typeof profile_version_skill_words>;

/*
 * Conversations with the assistant. Written out for the account's owner to
 * read and keep. The import does not bring them back: a proposal in one names
 * rows of the source by id, and a conversation that offers to apply a change
 * to a row that is not there is worse than none.
 */
export const CONVERSATION_COLUMNS = {
	id: false,
	user_id: false,
	profile_id: false,
	title: true,
	date_created: true,
	last_message_at: true
} as const satisfies Decided<typeof agent_conversations>;

export const CONVERSATION_MESSAGE_COLUMNS = {
	id: false,
	conversation_id: false,
	role: true,
	content: true,
	date_created: true,
	// Which profile was selected when it was sent: an id of this instance.
	profile_id: false,
	ai_chat_id: false
} as const satisfies Decided<typeof agent_messages>;

export const CONVERSATION_PROPOSAL_COLUMNS = {
	id: false,
	message_id: false,
	capability: true,
	rationale: true,
	// What it proposed to write, and what was there before.
	fields: true,
	previous: true,
	// The row it was about, with its label. The id is this instance's.
	target: true,
	created_row: true,
	applied_at: true,
	disposition: true,
	date_created: true
} as const satisfies Decided<typeof agent_message_proposals>;
