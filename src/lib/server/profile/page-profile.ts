/**
 * The profile tree as the page that renders it may carry it.
 *
 * A SvelteKit `load` serialises whatever it returns into the page, and the four
 * routes that render a profile (the resume, the CV, a share link and the
 * portfolio) returned the tree `getProfileByIdentifier` builds: every column of
 * the profile row and every published version, because the server needs all of
 * it before it renders. Nothing printed most of it, and anyone who opened the
 * page source could read all of it: the applicant's salary ask and freelance
 * rate, street address and postal code, KvK and VAT numbers, user id and
 * browser fingerprint, and the name of every version they had made. Twenty-four
 * of the dev profile's twenty-seven versions were tailored to one application
 * and named after it ("Senior AI Software Engineer — Booking.com"), so the
 * public CV was a list of where its owner was applying, with the tailoring
 * run's reason beside each decision. Found 2026-10-12, on dev and on preview.
 *
 * withoutFieldVariants was the same lesson learned once already, for the
 * wordings a version did not pick. This applies it and goes on from there, at
 * the one place every route hands the tree over.
 *
 * The rows were the third round (2026-12-05). The tree held every role, skill
 * and reference of the profile, and the renderer chose which to print: on a
 * dev profile the page carried nine roles where five printed, and references
 * and highlights no document prints at all. A row tagged off a document is
 * off it because its owner said so, and it was one "view source" away. A
 * document route now names what it renders (`documentRows`), and the tree it
 * hands over holds the rows that document prints and no others.
 */

import { createProfileFilter } from '#lib/components/ProfileDisplay/profile-filter.ts';
import { isAnonymous } from '#lib/resume-anonymity.ts';
import {
	CONTACT_ENTITY,
	isContactHidden,
	printedOtherProfiles
} from '#lib/resume-contact-fields.ts';
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import { anonymiseTree, identityOf } from '#lib/server/profile/anonymity.ts';
import { withoutFieldVariants } from '#lib/server/profile/field-variants.ts';
import { versionChain } from '#lib/server/profile/skill-words.ts';
import { withoutTags } from '#lib/server/profile/without-tags.ts';

/**
 * Profile columns a page may carry: what the renderers print, and the
 * pointers and dates that say nothing about the person.
 *
 * Every column of `profiles` is in exactly one of these two lists, and
 * page-profile.test.ts fails until a new one is, so a column added later is
 * decided about rather than shipped by default, which is how the salary asks
 * reached the page: the day they were added to the row.
 */
export const PAGE_PROFILE_COLUMNS = [
	'id',
	'slug',
	'name',
	'title',
	'subtitle',
	'headline',
	'summary',
	'about_me_text',
	'core_stack',
	'email_address',
	'phone_number',
	'personal_website',
	'linkedin_profile',
	'github_profile',
	'other_profiles',
	'nationality',
	'location',
	'location_url',
	'location_timezone',
	'country_code',
	'profile_photo_id',
	'meta_image_url',
	'dev_start_year',
	'python_js_start_year',
	'remote_start_year',
	'public_cv_version_id',
	'public_resume_version_id',
	'public_portfolio_version_id',
	'public_portfolio_theme_id',
	'is_default',
	'sort',
	'date_created',
	'date_updated'
] as const;

/**
 * Profile columns no page carries: money, the address and registrations of
 * the applicant's business, the account and its device, notification
 * settings, and contact channels no document prints. A showcase theme can
 * print the business block in its footer, beside this tree rather than in it
 * (server/profile/portfolio-business.ts).
 */
export const PRIVATE_PROFILE_COLUMNS = [
	'user_id',
	// Where the owner's tailoring starts: a version a visitor was never shown.
	'base_cv_version_id',
	'base_resume_version_id',
	'salary_employed',
	'salary_freelance',
	'salary_adjustments',
	'company_name',
	'street_address',
	'postal_code',
	'city',
	'vat_id',
	'kvk_number',
	'business_activities',
	// Says they are looking, which a current employer may read.
	'looking_for_text',
	// What the picks and the matcher read; a page prints `location`.
	'place',
	'whatsapp_number',
	'signal_profile',
	'telegram_username',
	'source_cv',
	'browser_user_agent',
	'browser_language',
	'browser_timezone',
	'ui_preferences',
	'email_digest_enabled',
	'email_digest_frequency_days',
	'email_digest_min_score',
	'email_digest_last_sent_at',
	'email_digest_preferred_hour',
	'email_digest_send_to',
	'printed_updated'
] as const;

/**
 * What a portfolio page carries of the columns above: what the site prints or links.
 * `portfolio/+page.server.ts` takes the phone number out where nothing offers it.
 */
export const PORTFOLIO_PROFILE_COLUMNS: ReadonlyArray<(typeof PAGE_PROFILE_COLUMNS)[number]> = [
	'slug',
	'name',
	'title',
	'subtitle',
	'headline',
	'summary',
	'about_me_text',
	'email_address',
	'phone_number',
	'personal_website',
	'linkedin_profile',
	'github_profile',
	'other_profiles',
	'location',
	'profile_photo_id',
	'meta_image_url'
];

/** The columns behind each contact field a version can hide (resume-contact-fields.ts). */
const CONTACT_COLUMNS: Record<string, ReadonlyArray<(typeof PAGE_PROFILE_COLUMNS)[number]>> = {
	email: ['email_address'],
	phone: ['phone_number'],
	location: ['location', 'location_url', 'location_timezone', 'country_code'],
	website: ['personal_website'],
	linkedin: ['linkedin_profile'],
	github: ['github_profile']
};

type PrivateColumn = (typeof PRIVATE_PROFILE_COLUMNS)[number];

/** A version as the tree holds it, as far as this module reads it. */
interface TreeVersion {
	id: number;
	slug: string | null;
	toggles: unknown;
	extension_links: Array<{ id: number; extended_id: number | null; extender_id: number | null }>;
	overrides?: unknown;
}

/**
 * A version as the page gets it: what createProfileFilter walks and applies.
 *
 * No name, because a version made for one application is named after it. No
 * reason or source on its decisions, because those are the tailoring run's
 * notes to the applicant, not part of the document.
 */
export interface PageVersion {
	id: number;
	slug: string | null;
	toggles: unknown;
	extension_links: Array<{ id: number; extended_id: number | null; extender_id: number | null }>;
	overrides: Array<{ entity_type: string; entity_id: number; action: string; sort: number | null }>;
}

export type PageProfile<T> = Omit<T, PrivateColumn | 'field_variants' | 'profile_versions'> & {
	profile_versions: PageVersion[];
};

/**
 * The versions the page renders with: the one it shows and everything it
 * builds on, which is all the renderer's filter ever reads. None for a page
 * that shows no version.
 */
function pageVersions(
	versions: ReadonlyArray<TreeVersion>,
	versionId: number | null | undefined
): PageVersion[] {
	if (!versionId) return [];
	const chain = new Set(versionChain(versions, versionId));
	return versions
		.filter((version) => chain.has(version.id))
		.map((version) => ({
			id: version.id,
			slug: version.slug,
			toggles: version.toggles,
			extension_links: version.extension_links.map((link) => ({
				id: link.id,
				extended_id: link.extended_id,
				extender_id: link.extender_id
			})),
			overrides: (Array.isArray(version.overrides) ? version.overrides : []).map(
				(row: {
					entity_type: string;
					entity_id: number;
					action: string;
					sort?: number | null;
				}) => ({
					entity_type: row.entity_type,
					entity_id: row.entity_id,
					action: row.action,
					sort: row.sort ?? null
				})
			)
		}));
}

/** Whether the page renders an anonymous version: one in its chain says so. */
export function pageIsAnonymous(page: { profile_versions: ReadonlyArray<{ toggles: unknown }> }) {
	return page.profile_versions.some((version) => isAnonymous(version.toggles));
}

/** The documents whose rows this module knows how to choose. */
export type PageDocument = 'resume' | 'cv';

type Row = Record<string, unknown>;

/** Rows to carry, or not, whatever the document prints: see createProfileFilter. */
export type RowDecision = (entityType: string, id: number | string) => boolean | undefined;

const rows = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : []);

/**
 * The rows a document prints, chosen with the renderers' own filter.
 *
 * This is ProfileDisplay's and StructuredResume's list of `filterOnTags`
 * calls, made here first: the same filter, the same version chain, the same
 * entity per list. The renderers still make them, and choosing twice chooses
 * the same rows, so the page prints what it printed. What changes is what the
 * page carries.
 *
 * A list is in here only when both renderers filter it that way. Languages
 * are not: the default layout prints them all. The one list no document
 * prints goes empty: the highlights, which belong to the portfolio site.
 *
 * A renderer that starts filtering another list has to add it here, or that
 * list's hidden rows are on the page again. A renderer that starts printing
 * one of the emptied lists gets nothing until it is taken out of here, which
 * is the failure someone notices.
 */
function documentRows(
	page: Row,
	versions: PageVersion[],
	document: PageDocument,
	versionId: number | null | undefined,
	decide?: RowDecision
): void {
	const { filterOnTags, filterReferences, toggles } = createProfileFilter(
		versions,
		document,
		versionId ?? null,
		'',
		decide
	);

	page.work_experiences = filterOnTags(
		rows(page.work_experiences),
		OVERRIDE_ENTITIES.workExperience
	).map((role) => ({
		...role,
		work_experience_achievements: filterOnTags(
			rows(role.work_experience_achievements),
			OVERRIDE_ENTITIES.achievement
		),
		work_experience_technologies: filterOnTags(
			rows(role.work_experience_technologies),
			OVERRIDE_ENTITIES.technology
		),
		// Printed under the role since 2026-12, each by its own Resume and CV
		// switches; see document-role-projects.ts.
		work_experience_projects: filterOnTags(
			rows(role.work_experience_projects),
			OVERRIDE_ENTITIES.roleProject
		)
	}));
	page.tech_skill_categories = filterOnTags(
		rows(page.tech_skill_categories),
		OVERRIDE_ENTITIES.skillCategory
	).map((category) => ({
		...category,
		tech_skills: filterOnTags(rows(category.tech_skills), OVERRIDE_ENTITIES.skill)
	}));
	page.side_projects = filterOnTags(rows(page.side_projects), OVERRIDE_ENTITIES.sideProject);
	page.educations = filterOnTags(rows(page.educations), OVERRIDE_ENTITIES.education);
	page.certificates = filterOnTags(rows(page.certificates));
	page.references = filterReferences(rows(page.references));
	page.highlights = [];

	// What the version hides in the document stays off the page's data (SEC-012).
	for (const [key, columns] of Object.entries(CONTACT_COLUMNS)) {
		const carried = decide?.(CONTACT_ENTITY, key) ?? !isContactHidden(key, toggles);
		if (!carried) for (const column of columns) page[column] = null;
	}
	page.other_profiles = printedOtherProfiles(page.other_profiles, toggles, document, decide);
	if (!toggles.includes('nationality')) page.nationality = null;
}

/**
 * The tree a document route returns for the page to render.
 *
 * `versionId` is the version the renderer will apply: the one the load
 * resolved, or the `?version=` slug it falls back to (renderedVersionId).
 * Applied after the overlays, which need the whole tree. `locale` is the
 * document's, for the words an anonymous one prints in place of a name.
 * `document` is the document the page renders, for a route that renders one:
 * the tree then holds only the rows that document prints (`documentRows`). Without
 * it the page is the portfolio's, whose rows portfolio-pages.ts chooses.
 *
 * `decide` is for the owner's own page that edits the document, which carries
 * rows the document leaves out. Never for a page someone else can open.
 *
 * A column left out here is null, as an empty one is, so the tree keeps its shape.
 */
export function pageProfile<T extends { profile_versions?: ReadonlyArray<TreeVersion> | null }>(
	profile: T,
	versionId: number | null | undefined,
	locale: string | null = null,
	document: PageDocument | null = null,
	decide?: RowDecision
): PageProfile<T> {
	// Read before the private columns go: the applicant's own company name is
	// one of them, and it is how an anonymous page recognises their business.
	const identity = identityOf(profile);
	const page: Record<string, unknown> = { ...withoutFieldVariants(profile) };
	for (const column of PRIVATE_PROFILE_COLUMNS) delete page[column];
	const versions = pageVersions(profile.profile_versions ?? [], versionId);
	page.profile_versions = versions;
	if (document) {
		documentRows(page, versions, document, versionId, decide);
	} else {
		for (const column of PAGE_PROFILE_COLUMNS) {
			if (column in page && !PORTFOLIO_PROFILE_COLUMNS.includes(column)) page[column] = null;
		}
	}
	if (pageIsAnonymous({ profile_versions: versions })) anonymiseTree(page, identity, locale);
	return (document ? withoutTags(page) : page) as PageProfile<T>;
}
