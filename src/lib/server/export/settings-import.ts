import { MAX_CORPUS_PICKS_PER_DAY } from '#lib/server/job/match-preferences.ts';
import {
	preferredPlaceSchema,
	searchTaskUpdateSchema
} from '#lib/server/validation/api-schemas.ts';
import { z } from 'zod';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq, and, inArray, asc } from 'drizzle-orm';
import {
	search_tasks,
	match_config,
	profiles,
	job_platforms,
	platform_profiles,
	platform_credentials,
	users
} from '#lib/server/db/schema.ts';
import type { ExportedEmailDigest, ExportedSearchTask, SettingsExportData } from './settings-types';
import {
	DIGEST_FREQUENCIES,
	DIGEST_MIN_SCORES,
	isDigestHour
} from '#lib/server/email/digest-settings.ts';
import { salaryFromExport, storedEmployed, storedFreelance } from '#lib/salary/settings.ts';
import {
	isDirectiveTopic,
	MAX_STATEMENT_CHARS,
	writeDirectives
} from '#lib/server/ai-chat/directives.ts';
import { config } from '#lib/server/config.ts';
import { platformOpenTo } from '#lib/server/job-platforms/access.ts';
import { isDemoAccount } from '#lib/server/utils/api-helpers.ts';
import { runGoing } from '#lib/server/import-tasks/delete-task.ts';
import { checkPublicHttpUrl } from '#lib/server/net/public-url.ts';
import { isTaskBrowserProvider } from '#lib/import-tasks/readiness.ts';
import { deviceLocaleFor } from '#lib/server/sjs-browser-locale.ts';
import { nextSlotAtHour } from '#lib/server/utils/zoned-hour.ts';
import { spreadRunSlot } from '#lib/import-tasks/run-spread.ts';
import { refreshPayFitQuietly } from '#lib/server/salary/pay-fit-store.ts';

/** A file's `match_config.places`, held to what the settings page could have saved. */
const PLACES = z.array(preferredPlaceSchema).max(20);

/**
 * The browser a file's task may name, held to what the task forms take, or null
 * for the server's own choice: a file from another instance can name one this
 * instance does not offer, and the task is still good without it.
 */
function browserProviderFrom(value: unknown): string | null {
	if (!isTaskBrowserProvider(value)) return null;
	return value === 'local' && !config.localBrowserAllowed ? null : value;
}

/**
 * A setting of a file's task, held to what the task page takes. Anything else is
 * left out, and the column's own default stands.
 */
function taskSetting<K extends 'max_jobs' | 'skip_first' | 'stop_after_duplicates' | 'login_mode'>(
	task: ExportedSearchTask,
	key: K
): z.output<(typeof searchTaskUpdateSchema.shape)[K]> | undefined {
	const parsed = searchTaskUpdateSchema.shape[key].safeParse(task[key]);
	return parsed.success
		? (parsed.data as z.output<(typeof searchTaskUpdateSchema.shape)[K]>)
		: undefined;
}

/**
 * A file's schedule, held to what the task page takes: another interval is no
 * schedule, and another hour is the default one.
 */
function scheduleFrom(task: ExportedSearchTask): { interval: number | null; hour: number } {
	const { schedule_interval_hours, schedule_preferred_hour } = searchTaskUpdateSchema.shape;
	return {
		interval: schedule_interval_hours.safeParse(task.schedule_interval_hours).data ?? null,
		hour: schedule_preferred_hour.safeParse(task.schedule_preferred_hour).data ?? 9
	};
}

/**
 * A file's email digest, held to what its settings page takes. Anything else is
 * left out, and the profile keeps what it has.
 */
function digestFrom(digest: ExportedEmailDigest): Partial<typeof profiles.$inferInsert> {
	const { enabled, frequency_days, min_score, preferred_hour, send_to } = digest;
	return {
		...(typeof enabled === 'boolean' ? { email_digest_enabled: enabled } : {}),
		...(DIGEST_FREQUENCIES.includes(frequency_days)
			? { email_digest_frequency_days: frequency_days }
			: {}),
		...(DIGEST_MIN_SCORES.includes(min_score) ? { email_digest_min_score: min_score } : {}),
		...(isDigestHour(preferred_hour) ? { email_digest_preferred_hour: preferred_hour } : {}),
		// Nothing reads it any more; it only travels.
		...(['profile', 'account', 'both'].includes(send_to as string)
			? { email_digest_send_to: send_to }
			: {})
	};
}

/**
 * The time zone an imported schedule starts in, which is what gets it a next run:
 * the scheduler only picks up a task that has one. Null for a demo account, and for
 * the template the demos are copied from, whose schedules are kept unstarted. A
 * demo's searches run on the browser of whoever made its link, and only so many
 * of them, which is not for an imported schedule to spend.
 */
async function scheduleTimezone(userId: string, profileId: number): Promise<string | null> {
	const user = await db.query.users.findFirst({
		where: eq(users.id, userId),
		columns: { is_demo: true, is_demo_template: true }
	});
	if (user?.is_demo || user?.is_demo_template) return null;
	return (await deviceLocaleFor(userId, profileId)).timezone ?? 'UTC';
}

/** Whether a file may not bring addresses into this account; see `isDemoAccount`. */
async function belongsToDemo(userId: string): Promise<boolean> {
	const user = await db.query.users.findFirst({
		where: eq(users.id, userId),
		columns: { is_demo: true }
	});
	return !!user && isDemoAccount(user);
}

/** The rows of `platforms` this account may point a task at (job-platforms/access.ts). */
async function openPlatforms<T extends { id: number }>(
	platforms: T[],
	userId: string,
	profileId: number
): Promise<T[]> {
	if (platforms.length === 0) return [];
	const user = await db.query.users.findFirst({
		where: eq(users.id, userId),
		columns: { is_admin: true }
	});
	const who = { userId, profileId, isAdmin: !!user?.is_admin };
	const open = await Promise.all(platforms.map((p) => platformOpenTo(p.id, who)));
	return platforms.filter((_, i) => open[i]);
}

export interface SettingsImportOptions {
	replaceExistingTasks: boolean;
	applyMatchConfig: boolean;
	applyEmailDigest: boolean;
	applySalary: boolean;
	applyDirectives: boolean;
	/**
	 * Take the tasks on any site, also one the target account could not pick
	 * itself. For a copy the app makes from a profile it holds (a demo account),
	 * never for a file.
	 */
	anySite?: boolean;
}

export interface SettingsImportSummary {
	tasksDeleted: number;
	tasksInserted: number;
	/** Sites this instance does not have, or that are not open to this account. */
	tasksSkippedUnknownPlatform: string[];
	/** Search URLs an import may not open, such as one inside a private network. */
	tasksSkippedUrl: string[];
	tasksWithoutCredential: string[];
	platformProfilesCreated: number;
	matchConfigUpdated: boolean;
	emailDigestUpdated: boolean;
	salaryUpdated: boolean;
	directivesImported: number;
	/** Topics this instance does not know, left out rather than failing the import. */
	directivesSkipped: string[];
}

/** Nothing was imported, for a reason the person can do something about. */
export class SettingsImportRefused extends Error {}

export function validateSettingsExport(data: unknown): data is SettingsExportData {
	if (!data || typeof data !== 'object') return false;
	const d = data as Record<string, unknown>;
	if (d.scope !== 'settings' || typeof d.version !== 'string') return false;
	if (d.search_tasks !== undefined && !Array.isArray(d.search_tasks)) return false;
	return true;
}

export async function importSettings(
	profileId: number,
	userId: string,
	data: SettingsExportData,
	options: SettingsImportOptions
): Promise<SettingsImportSummary> {
	const summary: SettingsImportSummary = {
		tasksDeleted: 0,
		tasksInserted: 0,
		tasksSkippedUnknownPlatform: [],
		tasksSkippedUrl: [],
		tasksWithoutCredential: [],
		platformProfilesCreated: 0,
		matchConfigUpdated: false,
		emailDigestUpdated: false,
		salaryUpdated: false,
		directivesImported: 0,
		directivesSkipped: []
	};

	const tasks = data.search_tasks ?? [];

	// Resolve all referenced platform_keys to ids on the target instance
	const taskKeys = Array.from(
		new Set(tasks.map((t) => t.platform_key).filter((k): k is string => k !== null))
	);

	const knownPlatforms = taskKeys.length
		? await db
				.select({
					id: job_platforms.id,
					key: job_platforms.key,
					fetch_mode: job_platforms.fetch_mode
				})
				.from(job_platforms)
				.where(inArray(job_platforms.key, taskKeys))
		: [];
	// Asked before the import replaces any task: a site one of them uses stays
	// open to this profile.
	const platformRows = options.anySite
		? knownPlatforms
		: await openPlatforms(knownPlatforms, userId, profileId);
	const addressesRefused =
		!options.anySite && tasks.some((t) => t.search_url) && (await belongsToDemo(userId));
	const platformIdByKey = new Map(platformRows.map((p) => [p.key, p.id]));
	const fetchModeById = new Map(knownPlatforms.map((p) => [p.id, p.fetch_mode]));

	// Existing platform_profiles on the target profile (per-profile runtime
	// state). These already wrap a credential and can be linked directly.
	const platformIds = platformRows.map((p) => p.id);
	const ppRows = platformIds.length
		? await db
				.select({ id: platform_profiles.id, platform_id: platform_profiles.platform_id })
				.from(platform_profiles)
				.where(
					and(
						eq(platform_profiles.profile_id, profileId),
						inArray(platform_profiles.platform_id, platformIds)
					)
				)
		: [];
	const ppIdByPlatformId = new Map(ppRows.map((r) => [r.platform_id!, r.id]));

	// Credentials live on the user, not the profile. If the user has a
	// credential for a platform but this profile has no platform_profiles
	// row pointing at it, we'll auto-create one on import.
	const credRows = platformIds.length
		? await db
				.select({
					id: platform_credentials.id,
					platform_id: platform_credentials.platform_id
				})
				.from(platform_credentials)
				.where(
					and(
						eq(platform_credentials.user_id, userId),
						inArray(platform_credentials.platform_id, platformIds)
					)
				)
				.orderBy(asc(platform_credentials.id))
		: [];
	const credIdByPlatformId = new Map<number, number>();
	for (const c of credRows) {
		if (!credIdByPlatformId.has(c.platform_id)) {
			credIdByPlatformId.set(c.platform_id, c.id);
		}
	}

	const timezone = tasks.some((t) => scheduleFrom(t).interval !== null)
		? await scheduleTimezone(userId, profileId)
		: null;

	await db.transaction(async (tx) => {
		if (options.replaceExistingTasks) {
			// As when a task is deleted on its page: a run that loses its task has
			// nobody left to charge (SEC-023). Not for the app's own copy, which has
			// written half a profile by now.
			if (!options.anySite) {
				const replaced = await tx
					.select({ id: search_tasks.id })
					.from(search_tasks)
					.where(eq(search_tasks.profile_id, profileId))
					.orderBy(asc(search_tasks.id))
					.for('update');
				const going = await runGoing(
					tx,
					replaced.map((task) => task.id)
				);
				if (going) {
					throw new SettingsImportRefused(
						going === 'running'
							? 'One of your imports is running. Stop it first, or leave your import tasks as they are.'
							: 'One of your imports is still stopping. Try again in a minute.'
					);
				}
			}
			const deleted = await tx
				.delete(search_tasks)
				.where(eq(search_tasks.profile_id, profileId))
				.returning({ id: search_tasks.id });
			summary.tasksDeleted = deleted.length;
		}

		const missingCredentialKeys = new Set<string>();

		for (const t of tasks) {
			const platformId = t.platform_key ? (platformIdByKey.get(t.platform_key) ?? null) : null;

			if (t.platform_key && platformId === null) {
				summary.tasksSkippedUnknownPlatform.push(t.platform_key);
				continue;
			}

			// A real browser opens it, so it is held to what the task forms take. A
			// task without its address would search something else, so it goes whole.
			if (t.search_url && (addressesRefused || !checkPublicHttpUrl(String(t.search_url)).ok)) {
				summary.tasksSkippedUrl.push(String(t.search_url));
				continue;
			}

			let platformProfileId =
				platformId !== null ? (ppIdByPlatformId.get(platformId) ?? null) : null;

			if (platformProfileId === null && platformId !== null) {
				const credId = credIdByPlatformId.get(platformId) ?? null;
				if (credId !== null) {
					// Target profile has no platform_profiles row for this platform
					// but the user owns a credential — wire one up so the task can use it.
					const [created] = await tx
						.insert(platform_profiles)
						.values({
							profile_id: profileId,
							platform_id: platformId,
							platform_credential_id: credId,
							date_created: new Date(),
							date_updated: new Date()
						})
						.returning({ id: platform_profiles.id });
					platformProfileId = created.id;
					ppIdByPlatformId.set(platformId, platformProfileId);
					summary.platformProfilesCreated += 1;
				} else if (t.platform_key) {
					missingCredentialKeys.add(t.platform_key);
				}
			}

			const schedule = scheduleFrom(t);
			await tx.insert(search_tasks).values({
				status: 'idle',
				date_created: new Date(),
				date_updated: new Date(),
				profile_id: profileId,
				platform_id: platformId,
				platform_profile_id: platformProfileId,
				search_url: t.search_url || null,
				navigation_type: t.navigation_type,
				stripped_html: t.stripped_html,
				is_active: t.is_active,
				max_jobs: taskSetting(t, 'max_jobs'),
				browser_provider: browserProviderFrom(t.browser_provider),
				search_term: t.search_term,
				skip_existing: t.skip_existing,
				skip_first: taskSetting(t, 'skip_first'),
				stop_after_duplicates: taskSetting(t, 'stop_after_duplicates'),
				keep_minimized: t.keep_minimized,
				ui_preferences: t.ui_preferences as Record<string, unknown>,
				note: t.note,
				schedule_interval_hours: schedule.interval,
				schedule_preferred_hour: schedule.hour,
				// As the task page has it: the next time it is that hour, whatever the
				// interval. The worker spaces the runs after that.
				next_scheduled_run:
					timezone !== null && schedule.interval !== null
						? spreadRunSlot(
								nextSlotAtHour(schedule.hour, timezone),
								platformId !== null ? fetchModeById.get(platformId) : null
							)
						: null,
				login_mode: taskSetting(t, 'login_mode'),
				search_location: t.search_location,
				// Places as the match config's are taken: a list that is not
				// places is left out, and the text beside them still reads.
				search_places: PLACES.safeParse(t.search_places).success
					? PLACES.parse(t.search_places)
					: null,
				search_remote_anywhere: t.search_remote_anywhere === true,
				search_filters: t.search_filters,
				// `debug_screenshots` is deliberately NOT taken from the file.
				//
				// It is staff-only everywhere else — the PATCH in
				// `api/import-tasks/[id]/+server.ts` 403s a non-staff user who
				// tries to set it — and this route has no staff check at all
				// (`requireAuth` only; `validateSettingsExport` inspects scope,
				// version and array-ness, nothing more). Carrying the field
				// through made export-edit-import a working bypass of that gate
				// for any user: it capture-screenshots every browser action onto
				// shared worker disk. A new task starts with the column default,
				// false, and staff turn it on where the gate can see them.
				debug_screenshots: false
			});
			summary.tasksInserted += 1;
		}

		summary.tasksWithoutCredential = Array.from(missingCredentialKeys);

		if (options.applyMatchConfig && data.match_config) {
			const existing = await tx.query.match_config.findFirst({
				where: eq(match_config.profile_id, profileId)
			});
			const mc = data.match_config;
			// A file from before the pay setting existed says nothing about it, which
			// leaves the profile's own choice standing rather than turning it off.
			const pay = {
				...(typeof mc.hide_below_ask === 'boolean' ? { hide_below_ask: mc.hide_below_ask } : {}),
				...(typeof mc.below_ask_tolerance_pct === 'number'
					? { below_ask_tolerance_pct: mc.below_ask_tolerance_pct }
					: {}),
				// Likewise for corpus picks, added later still.
				...(typeof mc.corpus_picks_enabled === 'boolean'
					? { corpus_picks_enabled: mc.corpus_picks_enabled }
					: {}),
				// Held to the form's range: every pick is paid for by the house, so a
				// file cannot ask for more than the settings page allows.
				...(Number.isInteger(mc.corpus_picks_per_day) &&
				mc.corpus_picks_per_day! >= 1 &&
				mc.corpus_picks_per_day! <= MAX_CORPUS_PICKS_PER_DAY
					? { corpus_picks_per_day: mc.corpus_picks_per_day }
					: {}),
				...(typeof mc.remote_abroad === 'boolean' ? { remote_abroad: mc.remote_abroad } : {}),
				// Places, added later again. A list that is not places is left out
				// rather than stored for every reader to trip on.
				...(PLACES.safeParse(mc.places).success
					? { places: PLACES.parse(mc.places) }
					: mc.places === null
						? { places: null }
						: {})
			};
			if (existing) {
				await tx
					.update(match_config)
					.set({
						date_updated: new Date(),
						name: mc.name,
						job_types: mc.job_types,
						experience_levels: mc.experience_levels,
						work_location: mc.work_location,
						locations: mc.locations,
						remote_only: mc.remote_only,
						...pay
					})
					.where(eq(match_config.profile_id, profileId));
			} else {
				await tx.insert(match_config).values({
					date_created: new Date(),
					date_updated: new Date(),
					profile_id: profileId,
					name: mc.name,
					job_types: mc.job_types,
					experience_levels: mc.experience_levels,
					work_location: mc.work_location,
					locations: mc.locations,
					remote_only: mc.remote_only,
					...pay
				});
			}
			summary.matchConfigUpdated = true;
		}

		if (options.applyEmailDigest && data.email_digest) {
			const digest = digestFrom(data.email_digest);
			if (Object.keys(digest).length > 0) {
				await tx.update(profiles).set(digest).where(eq(profiles.id, profileId));
				summary.emailDigestUpdated = true;
			}
		}

		if (options.applySalary && data.salary) {
			// Either shape: a settings file from before the salary split carries an
			// hourly base rate, converted here the way the migration converted it,
			// keeping the assumptions this profile already has.
			const current = await tx.query.profiles.findFirst({
				where: eq(profiles.id, profileId),
				columns: { salary_employed: true, salary_freelance: true }
			});
			const s = salaryFromExport(data.salary, {
				employed: storedEmployed(current?.salary_employed),
				freelance: storedFreelance(current?.salary_freelance)
			});

			await tx
				.update(profiles)
				.set({
					salary_employed: s.employed,
					salary_freelance: s.freelance,
					salary_adjustments: s.adjustments
				})
				.where(eq(profiles.id, profileId));

			summary.salaryUpdated = true;
		}

		// Each one supersedes its topic's live directive, keeping the date it was
		// stated; a topic the file does not mention keeps what it has. Through the
		// write layer rather than an insert, so the one-live-per-topic rule and
		// the history hold for an import exactly as for a proposal.
		if (options.applyDirectives && data.directives) {
			for (const d of data.directives) {
				const statement = typeof d.statement === 'string' ? d.statement.trim() : '';
				if (!isDirectiveTopic(d.topic) || !statement) {
					summary.directivesSkipped.push(String(d.topic));
					continue;
				}
				const stated = new Date(d.stated_at);
				const { written } = await writeDirectives(
					profileId,
					{ [d.topic]: statement.slice(0, MAX_STATEMENT_CHARS) },
					'import',
					{ statedAt: Number.isNaN(stated.getTime()) ? undefined : stated, tx }
				);
				summary.directivesImported += written.length;
			}
		}
	});

	// After the commit: the refresh reads through its own connection, and new
	// asks change whether every match pays them.
	if (summary.salaryUpdated) await refreshPayFitQuietly({ profileId }, 'a settings import');

	return summary;
}

/**
 * Apply the settings an export archive carries (`ExportEnvelope.settings`) to
 * the profile its restore just created. Only to a new one: replacing a
 * profile promises to leave its search settings alone, and the profile-import
 * page says so. A file that is not settings is ignored, so an archive from
 * before they travelled restores as it always did.
 */
export async function importArchiveSettings(
	newProfileId: number,
	userId: string,
	settings: unknown
): Promise<SettingsImportSummary | null> {
	if (!validateSettingsExport(settings)) return null;
	return importSettings(newProfileId, userId, settings, {
		// A new profile has no tasks to replace.
		replaceExistingTasks: false,
		applyMatchConfig: true,
		applyEmailDigest: true,
		// The archive's `salary_settings` already set it.
		applySalary: false,
		applyDirectives: true
	});
}
