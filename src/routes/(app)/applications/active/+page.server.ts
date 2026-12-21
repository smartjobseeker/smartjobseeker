import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq, and, inArray, isNull, gt, lte, or, desc } from 'drizzle-orm';
import { pruneUnlinkedPeople } from '#lib/server/applications/people.ts';
import {
	applications,
	application_letters,
	application_records,
	job_platforms
} from '#lib/server/db/schema.ts';
import {
	applicationStatusError,
	entryStage,
	STAGE_COLUMNS,
	writeApplicationStatus
} from '#lib/server/applications/status.ts';
import { writeApplicationSnooze } from '#lib/server/applications/snooze.ts';
import { attachLastActivity } from '#lib/server/applications/activity.ts';
import { activeStatuses, finishedStatuses } from '#lib/application-status.ts';
import {
	applicationTier,
	defaultSort,
	isSortKey,
	sortApplications,
	tiers
} from '#lib/application-ranking.ts';
import { snoozeError } from '#lib/application-snooze.ts';
import { today } from '#lib/application-records.ts';
import { getSelectedProfileId } from '../../profile/utils';

export const load: PageServerLoad = async ({ parent, url }) => {
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const group = url.searchParams.get('group') || 'all';
	const phase = url.searchParams.get('phase') || '';
	const platform = url.searchParams.get('platform') || '';
	const search = url.searchParams.get('q') || '';
	// An unrecognised value falls back rather than erroring: this is a URL people
	// edit and bookmark, and a bad one should give them the default list.
	const sortParam = url.searchParams.get('sort');
	const sort = isSortKey(sortParam) ? sortParam : defaultSort;

	const conditions = [eq(applications.profile_id, layoutData.selectedProfile.id)];

	// A snooze that has run out is not a snooze: the column keeps its date, and
	// the comparison against today is the whole of "it comes back on its own".
	const day = today();
	const notSnoozed = or(isNull(applications.snoozed_until), lte(applications.snoozed_until, day))!;

	if (group === 'active' || group === 'action') {
		conditions.push(inArray(applications.status, activeStatuses));
		// Both groups mean "what I am working on", which a paused application is
		// not — it is reachable under its own group and under All.
		conditions.push(notSnoozed);
		// "Needs Action" narrows no further in SQL. It used to, on the action
		// column alone; but half of what needs you is now an application that has
		// gone quiet, and that is derived from aggregates over two other tables.
		// Selecting the same rows as `active` and filtering on the tier below is
		// what keeps the group and the ranking's top two bands identical — a group
		// that disagreed with the order it is shown in is worse than a slower one.
	} else if (group === 'finished') {
		conditions.push(inArray(applications.status, finishedStatuses));
	} else if (group === 'snoozed') {
		conditions.push(gt(applications.snoozed_until, day));
	}

	if (phase) {
		conditions.push(eq(applications.status, phase));
	}

	// Note: platform and search filters that reference related job fields
	// can't easily be done in Drizzle relational queries, so we filter in-memory
	const allApplications = await db.query.applications.findMany({
		where: and(...conditions),
		with: {
			job: {
				with: {
					job_platform: true
				}
			},
			application_letters: {
				where: eq(application_letters.status, 'published'),
				limit: 1
			}
		},
		// Only so the in-memory sort below starts from something deterministic —
		// the order the page shows is `sortApplications`, not this.
		orderBy: desc(applications.date_created)
	});

	// Apply platform and search filters in-memory
	let filteredApplications = allApplications;

	if (platform) {
		const platformId = parseInt(platform);
		filteredApplications = filteredApplications.filter(
			(app) => app.job?.job_platform?.id === platformId
		);
	}

	if (search) {
		const q = search.toLowerCase();
		filteredApplications = filteredApplications.filter(
			(app) =>
				app.job?.title?.toLowerCase().includes(q) || app.job?.company?.toLowerCase().includes(q)
		);
	}

	// Derived after filtering, not before: the two aggregates are over the rows
	// being shown, and a search that cuts the list to three should not pay for
	// the other forty.
	const withActivity = await attachLastActivity(filteredApplications);

	const inGroup =
		group === 'action'
			? withActivity.filter((app) => {
					const tier = applicationTier(app, day);
					return tier === tiers.action || tier === tiers.followUp;
				})
			: withActivity;

	const ranked = sortApplications(inGroup, sort, day);

	// Get platforms that have applications for this profile (for the filter)
	const platformIds = new Set(
		allApplications.map((app) => app.job?.job_platform?.id).filter((id): id is number => id != null)
	);

	const platforms =
		platformIds.size > 0
			? await db.query.job_platforms.findMany({
					where: inArray(job_platforms.id, [...platformIds]),
					columns: { id: true, name: true }
				})
			: [];

	// Counted separately from the list because the point of the chip is to say
	// what is parked while you are looking at something else.
	const snoozedCount = await db.$count(
		applications,
		and(
			eq(applications.profile_id, layoutData.selectedProfile.id),
			gt(applications.snoozed_until, day)
		)
	);

	return {
		applications: ranked,
		platforms,
		currentGroup: group,
		currentPhase: phase,
		currentPlatform: platform,
		currentSearch: search,
		currentSort: sort,
		snoozedCount,
		// The server's day, so a card and the query that selected it never
		// disagree because the browser's clock is in another timezone.
		today: day,
		profileId: layoutData.selectedProfile.id
	};
};

export const actions: Actions = {
	updateStatus: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Not authenticated' });
		}

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) {
			return fail(400, { error: 'No profile selected' });
		}

		const formData = await request.formData();
		const id = parseInt(formData.get('id') as string);
		const status = formData.get('status') as string;

		if (isNaN(id)) {
			return fail(400, { error: 'Invalid application ID' });
		}

		const existing = await db.query.applications.findFirst({
			where: and(eq(applications.id, id), eq(applications.profile_id, profileId))
		});

		if (!existing) {
			return fail(404, { error: 'Application not found' });
		}

		const problem = applicationStatusError(status);
		if (problem) return fail(400, { error: problem });

		// The control here sets a status and nothing else, so an unchanged one has
		// nothing to write: without this, re-selecting the current status would
		// clear the stage, which is what a status MOVE means and not what this is.
		if (status === existing.status) return { success: true };

		// Stage deliberately cleared, rounds kept (by sending none). This used to
		// write the status column alone, so an application moved to "interviewing"
		// through here kept "Preparing" underneath it and never got the applied
		// date the application page sets: the same control meaning two different
		// things depending on which page it was on. Nothing in the UI posts here
		// today, which is how it drifted unnoticed; converged rather than left as a
		// trap for whoever wires it back up.
		const written = await writeApplicationStatus(id, profileId, {
			status,
			step: null,
			description: null
		});
		if (!written) return fail(404, { error: 'Application not found' });

		return { success: true };
	},

	// Pausing from the list rather than only from the application page: the case
	// this exists for is having too many in flight at once, which is a judgement
	// made while looking at all of them.
	snooze: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const formData = await request.formData();
		const id = parseInt(formData.get('id') as string);
		if (isNaN(id)) return fail(400, { error: 'Invalid application ID' });

		const until = ((formData.get('until') as string) ?? '').trim();
		const problem = snoozeError(until);
		if (problem) return fail(400, { error: problem });

		const reason = ((formData.get('reason') as string) ?? '').trim() || null;

		const written = await writeApplicationSnooze(id, profileId, { until, reason });
		if (!written) return fail(404, { error: 'Application not found' });

		return { success: true };
	},

	/**
	 * Record that a chaser went out, from the card that asked for one.
	 *
	 * Writes an activity entry rather than touching the status: nothing about
	 * where the employer has got to has changed, and the nudge is derived from
	 * when something last happened — so the entry IS the dismissal, and an
	 * honest one. It clears the badge because the silence really has ended.
	 *
	 * No content and no summariser pass. The entry is a marker the applicant can
	 * open and write into afterwards; running the LLM summary over an empty one
	 * would spend a call to learn nothing.
	 */
	followedUp: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const formData = await request.formData();
		const id = parseInt(formData.get('id') as string);
		if (isNaN(id)) return fail(400, { error: 'Invalid application ID' });

		const existing = await db.query.applications.findFirst({
			where: and(eq(applications.id, id), eq(applications.profile_id, profileId)),
			columns: { id: true, ...STAGE_COLUMNS }
		});
		if (!existing) return fail(404, { error: 'Application not found' });

		await db.insert(application_records).values({
			application_id: existing.id,
			// A follow-up is something you sent them, which is what `message` is.
			record_type: 'message',
			title: 'Followed up',
			content: null,
			step: entryStage(existing),
			event_date: today(),
			extraction_status: 'none',
			date_created: new Date()
		});

		return { success: true };
	},

	resume: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const formData = await request.formData();
		const id = parseInt(formData.get('id') as string);
		if (isNaN(id)) return fail(400, { error: 'Invalid application ID' });

		const written = await writeApplicationSnooze(id, profileId, { until: null });
		if (!written) return fail(404, { error: 'Application not found' });

		return { success: true };
	},

	delete: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Not authenticated' });
		}

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) {
			return fail(400, { error: 'No profile selected' });
		}

		const formData = await request.formData();
		const id = parseInt(formData.get('id') as string);

		if (isNaN(id)) {
			return fail(400, { error: 'Invalid application ID' });
		}

		const existing = await db.query.applications.findFirst({
			where: and(eq(applications.id, id), eq(applications.profile_id, profileId))
		});

		if (!existing) {
			return fail(404, { error: 'Application not found' });
		}

		await db.delete(applications).where(eq(applications.id, id));
		// The people who were on it alone go with it (applications/people.ts).
		await pruneUnlinkedPeople(profileId);

		return { success: true };
	}
};
