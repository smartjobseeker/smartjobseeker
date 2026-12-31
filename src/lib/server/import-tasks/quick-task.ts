/**
 * An import task from a site and keywords: the places and filters come from the
 * match settings (`first-search.ts`), the browser is the user's own connected
 * device, and the rest is the default.
 */
import { eq } from 'drizzle-orm';
import { firstSearch } from '#lib/import-tasks/first-search.ts';
import { config } from '#lib/server/config.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { job_platforms, tech_skill_categories, tech_skills } from '#lib/server/db/schema.ts';
import { readMatchPreferences } from '#lib/server/job/match-preferences.ts';
import { getPreferredDevice } from '#lib/server/sjs-browser-status.ts';
import { createImportTask, type NewImportTask } from './create-task.ts';
import { type ImportTaskUser, type Refused, refuse } from './outcome.ts';

const DEFAULT_MAX_JOBS = 25;

/** A site from the list, or the address of one that may not be in it. */
export type QuickTaskSite = { platformId: number } | { address: string };

export async function createQuickTask(
	site: QuickTaskSite,
	keywords: string | null,
	who: { user: ImportTaskUser; profileId: number }
): Promise<{ ok: true; taskId: number } | Refused> {
	const { user, profileId } = who;

	let address: URL | null = null;
	if ('address' in site) {
		try {
			address = new URL(site.address);
		} catch {
			return refuse(400, `"${site.address}" is not a web address.`);
		}
	}

	const platformId = 'platformId' in site ? site.platformId : null;
	const [platform, preferences, device, skills] = await Promise.all([
		platformId === null
			? undefined
			: db.query.job_platforms.findFirst({
					where: eq(job_platforms.id, platformId),
					columns: { search_page_url: true, fetch_mode: true }
				}),
		readMatchPreferences(profileId),
		getPreferredDevice(user.id),
		address
			? db
					.select({ name: tech_skills.name })
					.from(tech_skills)
					.innerJoin(tech_skill_categories, eq(tech_skills.category_id, tech_skill_categories.id))
					.where(eq(tech_skill_categories.profile_id, profileId))
			: []
	]);

	const isFeed = platform?.fetch_mode === 'feed';
	const search = firstSearch({
		isFeed,
		// An address with a query is a search somebody set up already: it is
		// imported as it is.
		searchable: address ? !address.search : !!platform?.search_page_url,
		earlierKeywords: [keywords],
		profileTitle: null,
		newSite: address !== null,
		skills: skills.flatMap((skill) => skill.name ?? []),
		workLocation: preferences.work_location,
		remoteOnly: preferences.remote_only,
		places: preferences.places
	});

	const input: NewImportTask = {
		site: {
			platformId,
			isNew: address !== null,
			url: address?.origin ?? null,
			name: null,
			loginPageUrl: null
		},
		searchUrl: address?.href ?? null,
		searchTerm: search.keywords,
		searchLocation: null,
		searchPlaces: search.places,
		searchRemoteAnywhere: search.remoteAnywhere,
		searchFilters: search.filters,
		note: null,
		isActive: true,
		browserProvider: device && !isFeed ? 'tunnel' : null,
		deviceId: device && !isFeed ? device.apiKeyId : null,
		maxJobs: config.defaultMaxJobs ?? DEFAULT_MAX_JOBS,
		skipFirst: null,
		stopAfterDuplicates: 5,
		skipExisting: true,
		keepMinimized: true,
		scheduleIntervalHours: null
	};

	const outcome = await createImportTask(input, who);
	if (outcome.ok || !address || !search.keywords) return outcome;
	// An address on a site we know is not searched with keywords, only opened
	// (custom-site.ts). Any other refusal comes back the same.
	return createImportTask(
		{
			...input,
			searchTerm: null,
			searchPlaces: null,
			searchRemoteAnywhere: false,
			searchFilters: {}
		},
		who
	);
}
