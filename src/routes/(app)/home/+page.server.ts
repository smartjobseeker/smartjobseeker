import type { Actions, PageServerLoad } from './$types';
import { fail } from '@sveltejs/kit';
import { takeWantedPage } from '#lib/server/auth/wanted-page.ts';
import { dbDirect as db, queryRaw, sql } from '#lib/server/db/index.ts';
import { eq, and, inArray, isNull, lte, notInArray, or, desc } from 'drizzle-orm';
import {
	match_config,
	profiles,
	search_tasks,
	job_matches,
	applications
} from '#lib/server/db/schema.ts';
import { finishedStatuses } from '#lib/application-status.ts';
import {
	hasUpcomingInterview,
	isInPlay,
	needsAction,
	sortApplications
} from '#lib/application-ranking.ts';
import { attachLastActivity } from '#lib/server/applications/activity.ts';
import { today } from '#lib/application-records.ts';
import { summarizeSearchTasks } from '#lib/search-task-status.ts';
import { jobPicksOn } from '#lib/server/job/job-picks.ts';
import { getMatchCounts } from '#lib/server/job/match-counts.ts';
import { SITE_COLUMNS } from '#lib/server/job-platforms/columns.ts';
import { visibleJobsOnly } from '#lib/server/jobs/job-access.ts';
import { getProfileSkillLevels } from '#lib/server/job/match-utils.ts';
import { saveJob, unsaveJob, rejectJob, unrejectJob } from '#lib/server/job/job-actions.ts';
import { getSelectedProfileId } from '../profile/utils';
import { payFilterSql } from '#lib/server/salary/pay-fit-store.ts';
import { payBadge } from '#lib/salary/pay-fit.ts';

// Top Matches ranking: the stored jm.total_score (how well the
// profile fits the job, times how well the job fits their preferences) ignores how
// old a posting is, so without a decay a 90-day-old job outranks a fresher,
// nearly-as-good one. We rank by score decayed against job age and drop
// likely-dead listings past a hard floor.
//
// The first GRACE days count as equally fresh (no decay) — exponential decay
// is steepest at the start, and without a grace window a 3-day age gap can
// flip a 9-point relevance gap between two jobs that are both ~2 weeks old.
// Decay only starts biting once a posting is genuinely old.
//
// All three are deliberately tunable — re-check the live distribution via
// `npm run debug-match-stats` in cloud before changing them.
const TOP_MATCH_AGE_GRACE_DAYS = 14; // jobs this fresh rank on pure score
const TOP_MATCH_AGE_HALFLIFE_DAYS = 21; // ~3-week soft decay after the grace window
const TOP_MATCH_MAX_AGE_DAYS = 60; // hard floor: never surface jobs older than this (real age)

// The dashboard shows the top of the pipeline, not all of it: these cards
// carry as much as the Applications list's, and twenty of them pushed Top
// Matches off the page. The rest are one "View all" away.
const ACTIVE_APPLICATIONS_SHOWN = 5;

// "80%+ Matches This Week" goes by the posting's date, the same as the job list's
// "Last 7 days" filter it links to, so the number is what the list then shows.
// Counting by when the match was made instead let month-old postings in: a new
// search brings in a board's whole backlog at once.
const FRESH_POSTING_DAYS = 7;

// A top match carries "New match" this long after it was scored.
const NEW_MATCH_DAYS = 2;

const DAY_MS = 86_400_000;

export const load: PageServerLoad = async ({ parent, url, cookies }) => {
	const layoutData = await parent();
	// Offered once, in the banner a new profile lands on (wanted-page.ts).
	const wantedPage = url.searchParams.get('created') === 'true' ? takeWantedPage(cookies) : null;

	if (!layoutData.selectedProfile) {
		return {
			wantedPage,
			profileCompleteness: null,
			matchConfig: null,
			searchTasks: null,
			hasMatches: false,
			stats: null,
			topMatches: null,
			profileSkillLevels: {},
			activeApplications: [],
			activeApplicationCount: 0,
			hasJobs: false,
			findsJobs: false,
			today: today(),
			wide: false
		};
	}

	const profileId = layoutData.selectedProfile.id;

	// Fetch match config first: the pay filter below reads it
	const matchConfig = await db.query.match_config.findFirst({
		where: eq(match_config.profile_id, profileId),
		columns: {
			id: true,
			job_types: true,
			experience_levels: true,
			work_location: true,
			locations: true,
			places: true,
			hide_below_ask: true,
			below_ask_tolerance_pct: true,
			corpus_picks_enabled: true
		}
	});

	// The tiles link into the job list and the top five stand for its top, so
	// both leave out what the list leaves out by default: jobs paying below the
	// ask, when Job Preferences say to. See salary/pay-fit-store.ts.
	const payTolerance = matchConfig?.below_ask_tolerance_pct ?? 10;
	const payShown = payFilterSql(matchConfig?.hide_below_ask ? 'fit' : 'any', payTolerance);

	const freshSince = new Date(Date.now() - FRESH_POSTING_DAYS * DAY_MS);

	const [
		profileData,
		searchTasksList,
		[sharedMatchCounts, curationStatsRaw, savedRaw],
		topMatchesRaw,
		profileSkillLevels,
		activeApplicationRows,
		[jobsRow]
	] = await Promise.all([
		// Lightweight profile fields for completeness check
		db.query.profiles.findFirst({
			where: eq(profiles.id, profileId),
			columns: { id: true },
			with: {
				tech_skill_categories: {
					columns: { id: true },
					with: { tech_skills: { columns: { id: true } } }
				},
				work_experiences: { columns: { id: true } },
				educations: { columns: { id: true } }
			}
		}),

		// Search tasks for this profile
		db.query.search_tasks.findMany({
			where: eq(search_tasks.profile_id, profileId),
			columns: {
				is_active: true,
				status: true,
				status_message: true,
				auto_disabled_at: true,
				user_paused_at: true
			}
		}),

		// Whether anything matched at all comes from the shared getMatchCounts
		// (same as the Match Progress page); the tiles count by score and mark.
		Promise.all([
			getMatchCounts(profileId),
			queryRaw<{ strong80: bigint; fresh80: bigint; fresh70: bigint }>(sql`
        SELECT
          COUNT(*) FILTER (WHERE jm.total_score >= 80 AND COALESCE(js.status, 'new') != 'rejected' AND ${payShown}) as strong80,
          COUNT(*) FILTER (WHERE jm.total_score >= 80 AND COALESCE(js.status, 'new') != 'rejected' AND ${payShown} AND j.date_posted >= ${freshSince}) as fresh80,
          COUNT(*) FILTER (WHERE jm.total_score >= 70 AND COALESCE(js.status, 'new') != 'rejected' AND ${payShown} AND j.date_posted >= ${freshSince}) as fresh70
        FROM job_matches jm
        JOIN jobs j ON j.id = jm.job_id
        LEFT JOIN job_statuses js ON js.profile_id = jm.profile_id AND js.job_id = jm.job_id
        WHERE jm.profile_id = ${profileId}
        ${visibleJobsOnly(profileId)}
      `),
			// Through job_statuses, as the Saved list is: a job can be saved before it
			// has a score.
			queryRaw<{ saved: bigint }>(sql`
        SELECT COUNT(*) as saved
        FROM job_statuses js
        JOIN jobs j ON j.id = js.job_id
        WHERE js.profile_id = ${profileId} AND js.status = 'saved'
        ${visibleJobsOnly(profileId)}
      `)
		]),

		// Top 5 matches: score (>= 70, excluding rejected ones and the jobs this
		// profile already has an application for, sent or not) decayed by job age so
		// stale postings sink below fresher ones, with a hard age floor that drops
		// likely-filled listings. age_days prefers the board's posted date and
		// falls back to when we first scraped it; GREATEST(0, …) guards against
		// bogus future dates blowing up the decay. The floor uses real age; the
		// decay subtracts the grace window first. See constants above.
		queryRaw<{ id: number }>(sql`
      SELECT id FROM (
        SELECT
          jm.id AS id,
          jm.total_score AS score,
          GREATEST(0, EXTRACT(epoch FROM now() - COALESCE(j.date_posted::timestamptz, j.date_created)) / 86400.0) AS age_days
        FROM job_matches jm
        JOIN jobs j ON j.id = jm.job_id
        LEFT JOIN job_statuses js ON js.profile_id = jm.profile_id AND js.job_id = jm.job_id
        WHERE jm.profile_id = ${profileId}
        AND jm.total_score >= 70
        AND COALESCE(js.status, 'new') != 'rejected'
        AND NOT EXISTS (
          SELECT 1 FROM applications a WHERE a.job_id = jm.job_id AND a.profile_id = ${profileId}
        )
        AND ${payShown}
        ${visibleJobsOnly(profileId)}
      ) ranked
      WHERE age_days <= ${TOP_MATCH_MAX_AGE_DAYS}
      ORDER BY score * exp(-GREATEST(0, age_days - ${TOP_MATCH_AGE_GRACE_DAYS}) / ${TOP_MATCH_AGE_HALFLIFE_DAYS}) DESC
      LIMIT 5
    `).then(async (ids) => {
			if (ids.length === 0) return [];
			const rows = await db.query.job_matches.findMany({
				where: inArray(
					job_matches.id,
					ids.map((r) => r.id)
				),
				with: {
					job: {
						columns: {
							id: true,
							title: true,
							company: true,
							office_location: true,
							source_url: true,
							job_description: true,
							salary_min: true,
							salary_max: true,
							salary_currency: true,
							salary_period: true,
							skills_required: true,
							work_location: true,
							job_types: true,
							experience_levels: true,
							date_posted: true,
							date_created: true
						},
						with: {
							job_platform: { columns: { id: true, name: true } }
						}
					}
				}
			});
			// Preserve the decay-ranked order from the raw query above — the
			// inArray fetch returns rows in an arbitrary order.
			const rank = new Map(ids.map((r, i) => [r.id, i]));
			return rows.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
		}),

		// Skill levels for match card highlighting
		getProfileSkillLevels(profileId),

		// Active applications
		db.query.applications.findMany({
			where: and(
				eq(applications.profile_id, profileId),
				notInArray(applications.status, finishedStatuses),
				// A snoozed application is deliberately not on the dashboard — that
				// is the whole point of parking it. It returns on its own when
				// `snoozed_until` falls due; nothing has to clear the column.
				or(isNull(applications.snoozed_until), lte(applications.snoozed_until, today()))
			),
			with: {
				job: {
					with: {
						job_platform: { columns: SITE_COLUMNS }
					}
				}
			},
			// Ordered by `sortApplications` below, not here. `date_updated` used to
			// be the order, which put whichever application was last *edited* on
			// top — a cover letter draft outranking an interview tomorrow.
			orderBy: desc(applications.date_created)
		}),

		// Getting Started's "Find jobs" step, beside a search task: any job this
		// profile holds, typed in by hand or brought by an import
		// (jobs/job-access.ts). Until 2026-12-20 the step before it asked for a
		// device, which only searches on sites that need a browser use; job
		// board searches and jobs added by hand need none.
		queryRaw<{ has_jobs: boolean }>(sql`
			SELECT EXISTS (SELECT 1 FROM job_importers WHERE profile_id = ${profileId}) AS has_jobs
		`)
	]);

	// The same rule the pipeline list uses, so the dashboard's shortlist is the
	// top of that list rather than a second opinion about what matters.
	const day = today();
	// Without the ones gone quiet, which have a tab of their own there.
	const inPlay = (await attachLastActivity(activeApplicationRows)).filter((app) =>
		isInPlay(app, day)
	);
	const activeApplications = sortApplications(inPlay, 'smart', day).slice(
		0,
		ACTIVE_APPLICATIONS_SHOWN
	);

	// The four tiles. Each number is counted the way the list behind it filters.
	const counts = curationStatsRaw[0];
	// Prefer the 80+ threshold, fall back to 70+ with fewer than 3 matches at 80+
	const useHighThreshold = Number(counts?.strong80 ?? 0) >= 3;
	const stats = {
		needsAction: inPlay.filter((app) => needsAction(app, day)).length,
		upcomingInterviews: inPlay.filter((app) => hasUpcomingInterview(app, day)).length,
		freshStrong: Number((useHighThreshold ? counts?.fresh80 : counts?.fresh70) ?? 0),
		strongThreshold: useHighThreshold ? 80 : 70,
		freshDays: FRESH_POSTING_DAYS,
		saved: Number(savedRaw[0]?.saved ?? 0)
	};

	// Compute profile completeness
	const totalSkills =
		profileData?.tech_skill_categories?.reduce((sum, cat) => sum + cat.tech_skills.length, 0) ?? 0;

	const hasWorkExperience = (profileData?.work_experiences?.length ?? 0) > 0;
	const hasEducation = (profileData?.educations?.length ?? 0) > 0;

	const profileCompleteness = {
		hasSkills: totalSkills > 0,
		skillCount: totalSkills,
		hasMatchConfig:
			matchConfig != null &&
			((matchConfig.job_types as string[]) ?? []).length > 0 &&
			((matchConfig.work_location as string[]) ?? []).length > 0,
		hasWorkExperience,
		hasEducation,
		hasExperienceOrEducation: hasWorkExperience || hasEducation
	};

	// Process top matches (filter out matches where the job was deleted)
	const newSince = Date.now() - NEW_MATCH_DAYS * DAY_MS;
	const topMatches = topMatchesRaw
		.filter((m) => m.job != null)
		.map((m) => ({
			id: m.id,
			score: m.score,
			total_score: m.total_score,
			preference_fit: m.preference_fit,
			preference_parts: m.preference_parts,
			match_summary: m.match_summary,
			matched_skills: m.matched_skills,
			skill_match_percentage: m.skill_match_percentage,
			pay: payBadge(m.pay_ratio, m.pay_ask, payTolerance),
			requirement_misses: m.requirement_misses,
			is_new: (m.date_created?.getTime() ?? 0) >= newSince,
			job: m.job!
		}));

	return {
		wantedPage,
		profileCompleteness,
		matchConfig: matchConfig ?? null,
		searchTasks: summarizeSearchTasks(searchTasksList),
		hasMatches: sharedMatchCounts.matchedCount > 0,
		stats,
		topMatches,
		profileSkillLevels,
		activeApplications,
		activeApplicationCount: inPlay.length,
		hasJobs: jobsRow?.has_jobs ?? false,
		findsJobs: jobPicksOn() && (matchConfig?.corpus_picks_enabled ?? true),
		// The server's day, so the nudge a card draws and the ranking that placed
		// it there cannot disagree because the browser sits in another timezone.
		today: day,
		// Side by side the two lists need more room than one does (+layout.svelte).
		wide: activeApplications.length > 0 && topMatches.length > 0
	};
};

function parseJobId(formData: FormData) {
	const jobId = parseInt(formData.get('jobId') as string);
	if (isNaN(jobId)) return null;
	return jobId;
}

async function getAuthProfileId(locals: App.Locals, cookies: import('@sveltejs/kit').Cookies) {
	const user = locals.user;
	if (!user) return null;
	return getSelectedProfileId(cookies, user.id);
}

export const actions: Actions = {
	saveJob: async ({ request, locals, cookies }) => {
		const profileId = await getAuthProfileId(locals, cookies);
		if (!profileId) return fail(401, { error: 'Not authenticated' });
		const jobId = parseJobId(await request.formData());
		if (!jobId) return fail(400, { error: 'Invalid job ID' });
		return saveJob(profileId, jobId);
	},

	unsaveJob: async ({ request, locals, cookies }) => {
		const profileId = await getAuthProfileId(locals, cookies);
		if (!profileId) return fail(401, { error: 'Not authenticated' });
		const jobId = parseJobId(await request.formData());
		if (!jobId) return fail(400, { error: 'Invalid job ID' });
		return unsaveJob(profileId, jobId);
	},

	rejectJob: async ({ request, locals, cookies }) => {
		const profileId = await getAuthProfileId(locals, cookies);
		if (!profileId) return fail(401, { error: 'Not authenticated' });
		const jobId = parseJobId(await request.formData());
		if (!jobId) return fail(400, { error: 'Invalid job ID' });
		return rejectJob(profileId, jobId);
	},

	unrejectJob: async ({ request, locals, cookies }) => {
		const profileId = await getAuthProfileId(locals, cookies);
		if (!profileId) return fail(401, { error: 'Not authenticated' });
		const jobId = parseJobId(await request.formData());
		if (!jobId) return fail(400, { error: 'Invalid job ID' });
		return unrejectJob(profileId, jobId);
	}
};
