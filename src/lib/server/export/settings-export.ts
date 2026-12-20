import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { search_tasks, match_config, profiles, job_platforms } from '#lib/server/db/schema.ts';
import type {
	SettingsExportData,
	ExportedSearchTask,
	ExportedMatchConfig,
	ExportedEmailDigest,
	ExportedSalary,
	ExportedDirective
} from './settings-types';
import { loadDirectives } from '#lib/server/ai-chat/directives.ts';
import { normalizeAdjustments, storedEmployed, storedFreelance } from '#lib/salary/settings.ts';

export interface SettingsExportOptions {
	includeTasks: boolean;
	includeMatchConfig: boolean;
	includeEmailDigest: boolean;
	includeSalary: boolean;
	includeDirectives: boolean;
}

export const defaultSettingsExportOptions: SettingsExportOptions = {
	includeTasks: true,
	includeMatchConfig: true,
	includeEmailDigest: true,
	includeSalary: true,
	includeDirectives: true
};

export async function buildSettingsExport(
	profileId: number,
	options: SettingsExportOptions = defaultSettingsExportOptions
): Promise<SettingsExportData> {
	const result: SettingsExportData = {
		version: '1.0',
		exported_at: new Date().toISOString(),
		scope: 'settings'
	};

	if (options.includeTasks) {
		const tasks = await db
			.select({ task: search_tasks, platform_key: job_platforms.key })
			.from(search_tasks)
			.leftJoin(job_platforms, eq(job_platforms.id, search_tasks.platform_id))
			.where(eq(search_tasks.profile_id, profileId));

		result.search_tasks = tasks.map<ExportedSearchTask>(({ task, platform_key }) => ({
			platform_key,
			search_url: task.search_url,
			navigation_type: task.navigation_type,
			stripped_html: task.stripped_html,
			is_active: task.is_active,
			max_jobs: task.max_jobs,
			browser_provider: task.browser_provider,
			search_term: task.search_term,
			skip_existing: task.skip_existing,
			skip_first: task.skip_first,
			stop_after_duplicates: task.stop_after_duplicates,
			keep_minimized: task.keep_minimized,
			ui_preferences: task.ui_preferences,
			note: task.note,
			schedule_interval_hours: task.schedule_interval_hours,
			schedule_preferred_hour: task.schedule_preferred_hour,
			login_mode: task.login_mode,
			search_location: task.search_location,
			search_places: task.search_places,
			search_remote_anywhere: task.search_remote_anywhere,
			search_filters: task.search_filters,
			// Not carried: import refuses it, so emitting it would promise a
			// round-trip that does not happen. It is per-debugging-session state
			// rather than a setting worth moving between profiles or
			// environments. See settings-import.ts.
			debug_screenshots: false
		}));
	}

	if (options.includeMatchConfig) {
		const mc = await db.query.match_config.findFirst({
			where: eq(match_config.profile_id, profileId)
		});
		if (mc) {
			result.match_config = {
				name: mc.name,
				job_types: mc.job_types,
				experience_levels: mc.experience_levels,
				work_location: mc.work_location,
				locations: mc.locations,
				places: mc.places,
				remote_only: mc.remote_only,
				hide_below_ask: mc.hide_below_ask,
				below_ask_tolerance_pct: mc.below_ask_tolerance_pct,
				corpus_picks_enabled: mc.corpus_picks_enabled,
				corpus_picks_per_day: mc.corpus_picks_per_day,
				remote_abroad: mc.remote_abroad
			} satisfies ExportedMatchConfig;
		}
	}

	if (options.includeEmailDigest) {
		const profile = await db.query.profiles.findFirst({
			where: eq(profiles.id, profileId),
			columns: {
				email_digest_enabled: true,
				email_digest_frequency_days: true,
				email_digest_min_score: true,
				email_digest_preferred_hour: true,
				email_digest_send_to: true
			}
		});
		if (profile) {
			result.email_digest = {
				enabled: profile.email_digest_enabled ?? false,
				frequency_days: profile.email_digest_frequency_days,
				min_score: profile.email_digest_min_score,
				preferred_hour: profile.email_digest_preferred_hour,
				send_to: profile.email_digest_send_to
			} satisfies ExportedEmailDigest;
		}
	}

	if (options.includeSalary) {
		// One read now the expectations table is gone; it was a Promise.all of two.
		const profile = await db.query.profiles.findFirst({
			where: eq(profiles.id, profileId),
			columns: {
				salary_employed: true,
				salary_freelance: true,
				salary_adjustments: true
			}
		});

		result.salary = {
			employed: storedEmployed(profile?.salary_employed),
			freelance: storedFreelance(profile?.salary_freelance),
			adjustments: normalizeAdjustments(profile?.salary_adjustments)
		} satisfies ExportedSalary;
	}

	// A memory that does not survive moving instances is one the applicant loses
	// by moving — the reason the plan asks for this.
	if (options.includeDirectives) {
		result.directives = (await loadDirectives(profileId)).map<ExportedDirective>((d) => ({
			topic: d.topic,
			statement: d.statement,
			stated_at: d.statedAt.toISOString()
		}));
	}

	return result;
}

/**
 * The settings an export archive carries (`ExportEnvelope.settings`): all of
 * them but salary, which a full export already carries as `salary_settings`.
 */
export function buildArchiveSettings(profileId: number): Promise<SettingsExportData> {
	return buildSettingsExport(profileId, {
		...defaultSettingsExportOptions,
		includeSalary: false
	});
}
