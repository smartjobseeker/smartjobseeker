/**
 * Job data processing and database operations
 * Contains: URL normalization, platform lookup, job upsert, salary formatting
 */

import { asc } from 'drizzle-orm';
import {
	dbDirect as db,
	eq,
	and,
	or,
	like,
	isNull,
	queryRawDirect,
	sql
} from '#lib/server/db/index.ts';
import {
	job_platforms,
	jobs as jobsTable,
	job_matches,
	job_importers
} from '#lib/server/db/schema.ts';
import { normalizeJobUrl } from '#lib/server/job/normalize-url.ts';
import { importWithoutListedPeople } from '#lib/server/jobs/person-removal.ts';
import { currentRemover } from '#lib/server/jobs/posting-removals.ts';
import {
	isOtherPosting,
	isSamePosting,
	isStub,
	muchShorter,
	postingAddress,
	postingId,
	postingKey,
	postingKeys,
	samePage,
	sharesId,
	textOverlap,
	type PostingIdentity
} from '#lib/server/jobs/same-posting.ts';
import { fitPlaces, MAX_NAME_LENGTH } from '#lib/server/jobs/fit-places.ts';
import { triggerMatchForImport } from '#lib/server/job/match-trigger.ts';
import { classifyRegion } from '#lib/data/job-taxonomy.ts';
import {
	normalizeExperienceLevels,
	normalizeJobType,
	normalizeWorkLocation
} from '#lib/data/job-normalize.ts';
import { normalizeSalaryPeriod } from '#lib/salary/conversion.ts';
import { log, logDebug } from '#lib/server/import-runs/run-log.ts';

// ============================================================================
// Formatting
// ============================================================================

/**
 * Format salary for display
 * @returns Formatted salary string or "-" if no salary data
 */
export function formatSalary(data: {
	salary_min: number | null;
	salary_max: number | null;
	salary_currency: string | null;
	salary_period: string | null;
}): string {
	if (!data.salary_min && !data.salary_max) return '-';
	const min = data.salary_min?.toLocaleString() || '?';
	const max = data.salary_max?.toLocaleString() || '?';
	const curr = data.salary_currency || '';
	const period = data.salary_period ? `/${data.salary_period}` : '';
	return `${curr}${min}-${max}${period}`;
}

/**
 * Log extracted job data in a readable format
 */
export function logExtractedJobData(jobData: {
	title: string | null;
	company: string | null;
	location: string | null;
	remote: string | null;
	job_type: string | null;
	salary_min: number | null;
	salary_max: number | null;
	salary_currency: string | null;
	salary_period: string | null;
	experience_levels: string[] | null;
	skills_required: string[] | null;
	skills_preferred: string[] | null;
	date_posted: Date | null;
	job_description: string | null;
	company_description: string | null;
	status: string | null;
}): void {
	logDebug(`📋 Extracted job data:`);
	logDebug(`   title: ${jobData.title || '(not found)'}`);
	logDebug(`   company: ${jobData.company || '(not found)'}`);
	logDebug(`   location: ${jobData.location || '(not found)'}`);
	logDebug(`   remote: ${jobData.remote || '(not found)'}`);
	logDebug(`   job_type: ${jobData.job_type || '(not found)'}`);
	logDebug(`   salary: ${formatSalary(jobData)}`);
	logDebug(`   experience: ${jobData.experience_levels?.join(', ') || '(not found)'}`);
	logDebug(
		`   skills_required: ${jobData.skills_required?.slice(0, 5).join(', ') || '(not found)'}${jobData.skills_required && jobData.skills_required.length > 5 ? ` (+${jobData.skills_required.length - 5} more)` : ''}`
	);
	logDebug(
		`   skills_preferred: ${jobData.skills_preferred?.slice(0, 3).join(', ') || '(none)'}${jobData.skills_preferred && jobData.skills_preferred.length > 3 ? ` (+${jobData.skills_preferred.length - 3} more)` : ''}`
	);
	logDebug(`   date_posted: ${jobData.date_posted || '(not found)'}`);
	logDebug(`   status: ${jobData.status || '(not found)'}`);
	logDebug(
		`   job_description: ${jobData.job_description ? `${jobData.job_description.length} chars` : '(not found)'}`
	);
	logDebug(
		`   company_description: ${jobData.company_description ? `${jobData.company_description.length} chars` : '(not found)'}`
	);
}

/**
 * Result of upserting a job
 */
export interface UpsertResult {
	id?: number;
	created?: boolean;
	skipped?: boolean;
	skipReason?: string;
	/** The normalized URL that was actually stored in the database */
	normalizedUrl?: string | null;
	changes?: {
		status?: { old: string | null; new: string | null };
		description?: boolean;
		skills?: { added: string[]; removed: string[] };
		salary?: { old: string; new: string };
	};
}

// ============================================================================
// Platform Lookup
// ============================================================================

/**
 * Get platform ID from URL hostname
 * @param url Job URL to extract platform from
 * @returns Platform ID or null if not found
 */
export async function getPlatformIdFromUrl(url: string): Promise<number | null> {
	try {
		const hostname = new URL(url).hostname;

		// Try to find platform by matching hostname
		const platform = await db.query.job_platforms.findFirst({
			where: or(
				like(job_platforms.url, `%${hostname}%`),
				like(job_platforms.url, `%${hostname.replace('www.', '')}%`)
			)
		});

		return platform?.id ?? null;
	} catch {
		return null;
	}
}

// ============================================================================
// Database Operations
// ============================================================================

/**
 * The rows of `jobs` this profile holds, by importing or applying (the rule of
 * `job-access.ts`). No profile holds nothing: compared with NULL, no row counts.
 */
const heldBy = (profileId: number | null) => sql`(
    EXISTS (SELECT 1 FROM job_importers held WHERE held.job_id = ${jobsTable.id} AND held.profile_id = ${profileId})
    OR EXISTS (SELECT 1 FROM applications held WHERE held.job_id = ${jobsTable.id} AND held.profile_id = ${profileId})
  )`;

/**
 * The job this profile already holds that is the posting being imported,
 * whatever date either was read with (`same-posting.ts`).
 *
 * Only among the jobs the profile holds: an import does not reach into another
 * account's job on the strength of a URL, which anyone can put on a page. And
 * only browser imports, never a hand-entered job or a feed's row, for the
 * reasons `upsertJob` gives where it matches by content.
 *
 * And only among jobs of the board being read, its ids included. The address
 * is whatever the page gave, so a listing elsewhere that links to an Indeed
 * posting would otherwise be written over the Indeed job.
 *
 * The oldest one wins, so that copies stored before 2026-12-27 are left behind
 * together until `scripts/merge-job-copies.ts` folds them.
 */
async function findHeldPosting(
	posting: PostingIdentity,
	platformId: number | null,
	profileId: number
) {
	const id = postingId(posting.source_url);
	// Narrows the rows down; isSamePosting decides. The id holds letters,
	// digits and nothing LIKE treats as a wildcard.
	const address = postingAddress(posting.source_url);
	const mentionsId = id
		? sql`${jobsTable.source_url} LIKE ${`%${id.slice(id.indexOf(':') + 1)}%`}`
		: address
			? eq(jobsTable.source_url, address)
			: sql`FALSE`;
	const key = postingKey(posting.source_url);
	const hadId = key ? sql`${key} = ANY(${jobsTable.other_posting_keys})` : sql`FALSE`;
	const candidates = await db.query.jobs.findMany({
		where: and(
			eq(jobsTable.created_manually, false),
			heldBy(profileId),
			sql`NOT EXISTS (SELECT 1 FROM ats_postings feed WHERE feed.job_id = ${jobsTable.id})`,
			platformId === null
				? isNull(jobsTable.job_platform_id)
				: eq(jobsTable.job_platform_id, platformId),
			or(mentionsId, hadId, sql`lower(${jobsTable.title}) = lower(${posting.title})`)
		),
		orderBy: asc(jobsTable.id)
	});
	return (
		candidates.find((job) => sharesId(job, posting) && isSamePosting(job, posting)) ??
		candidates.find((job) => isSamePosting(job, posting))
	);
}

/** The profiles that hold a job, by importing it or applying to it. */
async function holdersOf(jobId: number) {
	const rows = await queryRawDirect<{ profile_id: number; applied: boolean }>(sql`
    SELECT profile_id, bool_or(applied) AS applied FROM (
      SELECT profile_id, false AS applied FROM job_importers WHERE job_id = ${jobId}
      UNION ALL SELECT profile_id, true FROM applications WHERE job_id = ${jobId}
    ) held
    GROUP BY profile_id
  `);
	return rows.map((r) => ({ profile_id: Number(r.profile_id), applied: r.applied }));
}

const hasSkills = (job: { skills_required: unknown; skills_preferred: unknown }) =>
	[job.skills_required, job.skills_preferred].some(
		(list) => Array.isArray(list) && list.length > 0
	);

/**
 * Whether the stored text of a job stays when it is read again: when the new
 * reading has none or far less (a page half loaded, or the same one summed up),
 * or says the same. Nearly all of it is there already then, and it is not much
 * longer, since the stored one may have been cut short itself.
 */
function keepsText(stored: string | null, read: string | null): boolean {
	if (!stored?.trim()) return false;
	if (!read?.trim() || muchShorter(read, stored)) return true;
	const overlap = textOverlap(stored, read);
	return overlap !== null && overlap >= 0.9 && read.length <= stored.length * 1.15;
}

/** Record that a profile's import brought in, or came across, this job. */
async function recordImport(jobId: number, profileId: number): Promise<void> {
	await db
		.insert(job_importers)
		.values({ job_id: jobId, profile_id: profileId })
		.onConflictDoNothing({ target: [job_importers.job_id, job_importers.profile_id] });
	await triggerMatchForImport(profileId, jobId);
}

/**
 * Create or update job in database
 * @param jobData Job data extracted by the scraper
 * @param sourceUrl URL where the job was found (can be null if not determinable)
 * @param platformId ID of the job platform (from job_platforms table)
 * @param existingJobId Optional job ID for direct update (bypasses content matching)
 * @param listedAs What the list it was found on links to it by, as `postingKey`
 *   gives it. Some lists use another number than the posting's own address, and
 *   the next import knows the job by what the list says. It is only remembered:
 *   which stored job this is, the posting itself decides.
 * @returns Object with job ID and whether it was created or updated
 */
export async function upsertJob(
	jobData: {
		title: string;
		job_description: string | null;
		company_description: string | null;
		company: string | null;
		job_poster: string | null;
		date_posted: Date | null;
		/** The last day to apply, YYYY-MM-DD, when the posting says. */
		closes_on?: string | null;
		location: string | null;
		remote: string | null;
		experience_levels: string[] | null;
		job_type: string | null;
		salary_min: number | null;
		salary_max: number | null;
		salary_currency: string | null;
		salary_period: string | null;
		salary_duration_weeks: number | null;
		skills_required: string[] | null;
		skills_preferred: string[] | null;
		responsibilities: string[] | null;
		soft_skills: string[] | null;
		status: string | null;
		source_html_stripped?: string | null;
		ai_chat_extraction?: number | null;
	},
	sourceUrl: string | null,
	platformId: number | string | null,
	existingJobId?: number | null,
	importedByProfileId?: number | null,
	listedAs?: string | null
): Promise<UpsertResult> {
	// Normalize URL for storage (not used for matching)
	const normalizedUrl = sourceUrl ? normalizeJobUrl(sourceUrl) : null;

	// Ensure platformId is a number or null
	const numericPlatformId = platformId !== null ? Number(platformId) : null;

	const currentDate = new Date();

	// People who asked to be taken out of postings stay out of them: what the
	// import read is checked against the list before anything is matched or
	// written (oss jobs/person-removal.ts). Every import comes through here: a
	// search's own read, a re-read, a feed posting taken into a profile's jobs.
	// A page a search captured was cleaned before the model read it
	// (extraction/listed-people.ts), so for those this is the second check.
	// Every text field goes through it, not a chosen few: a name can stand in
	// a location or a list of responsibilities too.
	// It has to come before the poster fallback below: a posting whose poster
	// was a listed person is then stored under the platform's name, and found
	// under it again by the next import, where a different poster each time
	// would make a second job of the same posting.
	const withoutThem = importWithoutListedPeople(jobData, await currentRemover());
	if (withoutThem.removed > 0) {
		jobData = withoutThem.value;
		logDebug(`      Took ${withoutThem.removed} listed detail(s) out of the posting`);
	}

	// Look up platform name (needed for job_poster fallback and company dedup)
	let platformName: string | null = null;
	let fromFeed = false;
	if (numericPlatformId !== null) {
		const platform = await db.query.job_platforms.findFirst({
			where: eq(job_platforms.id, numericPlatformId),
			columns: { name: true, fetch_mode: true }
		});
		platformName = platform?.name ?? null;
		fromFeed = platform?.fetch_mode === 'feed';
	}

	// Determine job_poster (fallback to platform name)
	let effectiveJobPoster = jobData.job_poster?.trim().slice(0, MAX_NAME_LENGTH) || null;
	if (!effectiveJobPoster && platformName) {
		effectiveJobPoster = platformName;
		logDebug(`      Using platform name as job_poster: ${platformName}`);
	}

	// Validate required fields for uniqueness
	const title = jobData.title?.trim().slice(0, MAX_NAME_LENGTH);
	if (!title || !effectiveJobPoster) {
		return {
			skipped: true,
			skipReason: `Missing required fields for uniqueness: ${!title ? 'title' : 'job_poster'}`
		};
	}

	// Determine date for matching (fallback to date_created for first import)
	const dateForMatching = jobData.date_posted || currentDate;
	// date_posted is a Drizzle `date()` column (string mode) — store as YYYY-MM-DD
	const datePostedString = dateForMatching.toISOString().split('T')[0];

	// Normalize location for matching (empty string → null)
	// Strip work arrangement terms (remote, hybrid, etc.) — these aren't real locations
	const rawLocation = fitPlaces(jobData.location?.trim() ?? '') || null;
	// When the location IS a work arrangement ("Remote", "Worldwide", "Werk van
	// thuis"), that is worth keeping rather than only detecting. This used to be
	// computed purely to decide whether to null the location, and the answer was
	// thrown away — so a posting whose only remote signal was its location field
	// ended up with no office_location AND no work_location, indistinguishable
	// from a job we simply knew nothing about.
	const locationAsWorkArrangement = rawLocation ? normalizeWorkLocation(rawLocation) : null;
	const locationForMatching = locationAsWorkArrangement ? null : rawLocation;

	// Strip company if it's just the platform name (recruitment sites show their own name, not the hiring company)
	const rawCompany = jobData.company?.trim().slice(0, MAX_NAME_LENGTH) || null;
	const effectiveCompany =
		rawCompany && platformName && rawCompany.toLowerCase() === platformName.toLowerCase()
			? null
			: rawCompany;

	const posting: PostingIdentity = {
		source_url: normalizedUrl,
		title,
		company: effectiveCompany,
		office_location: locationForMatching,
		job_description: jobData.job_description,
		source_html_stripped: jobData.source_html_stripped
	};

	// Find existing job: by ID if provided, then the profile's own copy of this
	// posting, then by content matching
	let existing;
	if (existingJobId) {
		// Direct lookup by ID (for re-scraping)
		existing = await db.query.jobs.findFirst({
			where: eq(jobsTable.id, existingJobId)
		});
	} else if (!fromFeed && importedByProfileId) {
		existing = await findHeldPosting(posting, numericPlatformId, importedByProfileId);
	}
	if (!existing && !existingJobId) {
		// Match by content: title + job_poster + date_posted + office_location
		// Office location can be null for remote jobs or when info is absent - null matches null.
		// Two companies can agree on all four, so a row that is visibly another
		// posting is passed over (`isOtherPosting`).
		//
		// Never a hand-entered job. Those belong to whoever typed them in
		// (oss jobs/manual-jobs.ts): merging a scrape into one overwrote what
		// they wrote with the board's text and gave the importing profile an
		// importer row on it, so it could open, list and (until 2026-12-08)
		// edit someone else's confidential job. A collision is rare by
		// accident, but under open registration the device that sends the
		// page is the importer's own, so it is not only accident.
		//
		// And never across the two kinds of imported job. Both are their
		// holders' alone (oss jobs/job-access.ts), but a posting from a
		// career-site feed is one the service fetched itself, and a demo copy
		// takes over the feed postings its source holds (oss demo/provision.ts).
		// A browser import merged into a feed's row would pass what that browser
		// read as the feed's, and a feed posting merged into a browser's row
		// would leave a feed pointing at it. "A feed's row" is the same test
		// the app uses: a corpus posting points at it.
		const feedRow = sql`EXISTS (SELECT 1 FROM ats_postings feed WHERE feed.job_id = ${jobsTable.id})`;
		//
		// A feed posting joins only the job it made itself, which it finds when two
		// profiles take it at once. On some job boards anyone can place a posting,
		// and a copy of a job would put its own text in front of everyone who
		// holds that one (SEC-100). So a job that two sites list is there twice.
		const ownFeedRow = sql`EXISTS (
			SELECT 1 FROM ats_postings feed
			 WHERE feed.job_id = ${jobsTable.id} AND feed.source_url = ${sourceUrl}
		)`;
		//
		// And a browser import only into a job this profile holds. What a
		// browser hands over is its owner's word, so on a shared row either
		// account could change the text and the link the other one sees, and a
		// row whose account is gone still has that account's. Anyone else gets
		// a row of their own (until 2026-12-27 they joined the one there was),
		// and an import nobody is named for finds none.
		const sameDay = await db.query.jobs.findMany({
			where: and(
				fromFeed ? undefined : heldBy(importedByProfileId ?? null),
				eq(jobsTable.created_manually, false),
				fromFeed ? ownFeedRow : sql`NOT ${feedRow}`,
				eq(jobsTable.title, title),
				eq(jobsTable.job_poster, effectiveJobPoster),
				sql`${jobsTable.date_posted} = ${datePostedString}`,
				locationForMatching
					? eq(jobsTable.office_location, locationForMatching)
					: isNull(jobsTable.office_location)
			),
			orderBy: asc(jobsTable.id)
		});
		// An id says nothing on another board: the address is whatever the page
		// gave, and a listing there may link to this one.
		existing = sameDay.find(
			(job) =>
				!isOtherPosting(job, posting) &&
				(job.job_platform_id === numericPlatformId ||
					!isOtherPosting(job, { ...posting, source_url: null }))
		);
	}

	// Default status to "hiring" if not explicitly set
	// Assumption: if a job is posted and not explicitly closed, it's hiring
	const effectiveStatus = jobData.status || 'hiring';

	// Convert single values to arrays for multi-select JSON fields
	// Explicitly whitelist allowed database fields to avoid extraneous metadata
	const baseJobData = {
		title: title, // Use validated title
		job_description: jobData.job_description,
		company_description: jobData.company_description,
		company: effectiveCompany,
		date_posted: datePostedString, // Use date with fallback (for uniqueness)
		closes_on: jobData.closes_on ?? null,
		office_location: locationForMatching, // Use normalized location (for uniqueness)
		region: classifyRegion(locationForMatching),
		salary_min: jobData.salary_min,
		salary_max: jobData.salary_max,
		salary_currency: jobData.salary_currency,
		salary_period: normalizeSalaryPeriod(jobData.salary_period) || jobData.salary_period,
		salary_duration_weeks: jobData.salary_duration_weeks,
		source_html_stripped: jobData.source_html_stripped || null
	};

	const multiSelectData = {
		// An explicit `remote` field from the posting wins; the location-derived
		// arrangement only fills the gap when the scraper found no such field.
		work_location: normalizeWorkLocation(jobData.remote) ?? locationAsWorkArrangement,
		job_types: normalizeJobType(jobData.job_type),
		experience_levels: normalizeExperienceLevels(jobData.experience_levels)
	};

	if (existing) {
		// What an import that ran into a job it knows leaves as it is. Asking
		// for this job again by its id (a re-read) replaces everything instead.
		const cameAcross = !existingJobId;

		// The first date it was read with is the closest to when it was posted:
		// a board that shows none reads as "today" on every run, and a job that
		// is new every morning never sinks in the list.
		if (existing.date_posted && (cameAcross || !jobData.date_posted)) {
			baseJobData.date_posted = existing.date_posted;
		}

		let appliedTo = false;
		if (cameAcross && !fromFeed && importedByProfileId) {
			const holders = await holdersOf(existing.id);
			if (holders.some((h) => h.profile_id !== importedByProfileId)) {
				// Shared from before accounts got rows of their own: noted as still
				// there, and otherwise left as both of them know it.
				await db
					.update(jobsTable)
					.set({ last_scraped: currentDate, scrape_count: (existing.scrape_count || 0) + 1 })
					.where(eq(jobsTable.id, existing.id));
				await recordImport(existing.id, importedByProfileId);
				log(`      💾 Job #${existing.id} is still up`);
				return { id: existing.id, created: false, normalizedUrl };
			}

			appliedTo = holders.some((h) => h.applied);
			// What this reading does not say was said before, and stays. For a
			// job they applied to the stored one goes first: it is the record of
			// what they applied to, and only its gaps are filled.
			const settle = <T>(stored: T, read: T): T =>
				appliedTo ? (stored ?? read) : (read ?? stored);

			baseJobData.title = settle(existing.title, title) ?? title;
			baseJobData.company = settle(existing.company, baseJobData.company);
			baseJobData.closes_on = settle(existing.closes_on, baseJobData.closes_on);
			baseJobData.office_location = settle(existing.office_location, baseJobData.office_location);
			baseJobData.region = classifyRegion(baseJobData.office_location);
			multiSelectData.work_location = settle(
				existing.work_location as string[] | null,
				multiSelectData.work_location
			);
			multiSelectData.job_types = settle(
				existing.job_types as string[] | null,
				multiSelectData.job_types
			);
			multiSelectData.experience_levels = settle(
				existing.experience_levels as string[] | null,
				multiSelectData.experience_levels
			);
			effectiveJobPoster = settle(existing.job_poster, effectiveJobPoster) ?? effectiveJobPoster;

			// An amount goes with its currency and its period, so pay is one thing.
			const statesPay = (job: { salary_min: number | null; salary_max: number | null }) =>
				job.salary_min !== null || job.salary_max !== null;
			if (statesPay(existing) && (appliedTo || !statesPay(jobData))) {
				const { salary_min, salary_max, salary_currency, salary_period, salary_duration_weeks } =
					existing;
				const pay = {
					salary_min,
					salary_max,
					salary_currency,
					salary_period,
					salary_duration_weeks
				};
				Object.assign(baseJobData, pay);
				jobData = { ...jobData, ...pay };
			}

			// The model words the same page a little differently every time, and
			// each new wording was scored again. So the text and what was read
			// from it stay while the posting says what it said. A posting put up
			// a second time says what the first one did.
			const postedAgain = !sharesId(existing, posting) && samePage(existing, posting);
			const textStays = appliedTo
				? !isStub(existing.job_description) ||
					muchShorter(jobData.job_description, existing.job_description)
				: postedAgain || keepsText(existing.job_description, jobData.job_description);
			if (textStays) {
				baseJobData.job_description = existing.job_description;
				baseJobData.company_description = existing.company_description;
				baseJobData.source_html_stripped = existing.source_html_stripped;
				jobData = {
					...jobData,
					job_description: existing.job_description,
					ai_chat_extraction: existing.ai_chat_extraction
				};
			} else {
				baseJobData.company_description ??= existing.company_description;
			}
			if (hasSkills(existing) && (textStays || !hasSkills(jobData))) {
				jobData = {
					...jobData,
					skills_required: existing.skills_required as string[] | null,
					skills_preferred: existing.skills_preferred as string[] | null,
					responsibilities: existing.responsibilities as string[] | null,
					soft_skills: existing.soft_skills as string[] | null
				};
			}
		}

		// The address follows the posting: a repost has a new one, and a row
		// another company's job was written over still has that job's. Not of a
		// job they applied to: that is where they applied. Nor to another board.
		const mayMove =
			cameAcross && !fromFeed && !appliedTo && existing.job_platform_id === numericPlatformId;
		const newId = mayMove ? postingId(normalizedUrl) : null;
		const movedTo = newId && newId !== postingId(existing.source_url) ? normalizedUrl : null;

		// The numbers it goes by besides the one in its address, so that the next
		// import knows the posting under each of them without opening it.
		const ownKey = postingKey(movedTo ?? existing.source_url);
		const otherKeys =
			cameAcross && !fromFeed && existing.job_platform_id === numericPlatformId
				? [
						...new Set([
							...postingKeys(existing),
							...postingKeys(posting),
							...(listedAs ? [listedAs] : [])
						])
					].filter((key) => key !== ownKey)
				: existing.other_posting_keys;

		// Detect changes before updating
		const changes: UpsertResult['changes'] = {};

		// Status change
		if (existing.status !== effectiveStatus) {
			changes.status = { old: existing.status, new: effectiveStatus };
		}

		// Description change (just flag, don't compare full text)
		if (jobData.job_description && existing.job_description !== jobData.job_description) {
			changes.description = true;
		}

		// Skills change (check both required and preferred)
		const oldSkillsRequired = (existing.skills_required as string[] | null) || [];
		const newSkillsRequired = jobData.skills_required || [];
		const addedRequired = newSkillsRequired.filter((s) => !oldSkillsRequired.includes(s));
		const removedRequired = oldSkillsRequired.filter((s) => !newSkillsRequired.includes(s));

		const oldSkillsPreferred = (existing.skills_preferred as string[] | null) || [];
		const newSkillsPreferred = jobData.skills_preferred || [];
		const addedPreferred = newSkillsPreferred.filter((s) => !oldSkillsPreferred.includes(s));
		const removedPreferred = oldSkillsPreferred.filter((s) => !newSkillsPreferred.includes(s));

		const added = [...addedRequired, ...addedPreferred];
		const removed = [...removedRequired, ...removedPreferred];
		if (added.length > 0 || removed.length > 0) {
			changes.skills = { added, removed };
		}

		// Salary change
		const oldSalary = formatSalary({
			salary_min: existing.salary_min,
			salary_max: existing.salary_max,
			salary_currency: existing.salary_currency,
			salary_period: existing.salary_period
		});
		const newSalary = formatSalary(jobData);
		if (oldSalary !== newSalary && newSalary !== '-') {
			changes.salary = { old: oldSalary, new: newSalary };
		}

		await db
			.update(jobsTable)
			.set({
				...baseJobData,
				...multiSelectData,
				...(movedTo ? { source_url: movedTo } : {}),
				other_posting_keys: otherKeys,
				job_poster: effectiveJobPoster,
				status: effectiveStatus,
				skills_required: jobData.skills_required,
				skills_preferred: jobData.skills_preferred,
				responsibilities: jobData.responsibilities,
				soft_skills: jobData.soft_skills,
				ai_chat_extraction: jobData.ai_chat_extraction,
				import_error: null,
				last_scraped: currentDate,
				scrape_count: (existing.scrape_count || 0) + 1,
				date_updated: currentDate
			})
			.where(eq(jobsTable.id, existing.id));

		// Trigger re-matching when significant data changes that affect match scoring.
		// Delete existing match records so the matcher re-evaluates in the next cycle.
		const descriptionWasEmpty = !existing.job_description || existing.job_description.length < 50;
		const descriptionNowHasContent =
			!!jobData.job_description && jobData.job_description.length >= 50;
		const needsRematch =
			changes.skills ||
			(descriptionWasEmpty && descriptionNowHasContent) ||
			changes.status?.new === 'closed';

		if (needsRematch) {
			const reasons: string[] = [];
			if (changes.skills) reasons.push('skills changed');
			if (descriptionWasEmpty && descriptionNowHasContent) reasons.push('description added');
			if (changes.status?.new === 'closed') reasons.push('job closed');

			// Flag rather than delete: the row stays so the previous score is still
			// shown and an accidental disappearance stays distinguishable from a
			// deliberate re-match. The matcher clears the flag once it re-scores.
			const flagged = await db
				.update(job_matches)
				.set({ rescore_requested_at: new Date() })
				.where(eq(job_matches.job_id, existing.id));
			if ((flagged.rowCount ?? 0) > 0) {
				log(
					`      🔄 Queued re-match for job #${existing.id} (${reasons.join(', ')}) — flagged ${flagged.rowCount} match(es)`
				);
			}
		}

		// Record who imported this job
		if (importedByProfileId) {
			await recordImport(existing.id, importedByProfileId);
		}

		log(`      💾 Updated job #${existing.id}`);
		return {
			id: existing.id,
			created: false,
			normalizedUrl,
			changes: Object.keys(changes).length > 0 ? changes : undefined
		};
	} else {
		const [newJob] = await db
			.insert(jobsTable)
			.values({
				...baseJobData,
				...multiSelectData,
				job_poster: effectiveJobPoster,
				status: effectiveStatus,
				skills_required: jobData.skills_required,
				skills_preferred: jobData.skills_preferred,
				responsibilities: jobData.responsibilities,
				soft_skills: jobData.soft_skills,
				ai_chat_extraction: jobData.ai_chat_extraction,
				source_url: normalizedUrl, // Use normalized URL
				other_posting_keys: listedAs && listedAs !== postingKey(normalizedUrl) ? [listedAs] : [],
				job_platform_id: numericPlatformId,
				last_scraped: currentDate,
				scrape_count: 1,
				date_created: currentDate,
				date_updated: currentDate
			})
			.returning();

		// Record who imported this job
		if (importedByProfileId) {
			await recordImport(newJob.id, importedByProfileId);
		}

		log(`      💾 Created job #${newJob.id}`);
		return { id: newJob.id, created: true, normalizedUrl };
	}
}
