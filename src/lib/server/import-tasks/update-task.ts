/**
 * Changing an import task: every rule about what may be put on one that is
 * already there, for the task page and for whatever else edits one.
 */
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { platform_credentials, search_tasks } from '#lib/server/db/schema.ts';
import { config } from '#lib/server/config.ts';
import { hasCredentialAccess } from '#lib/server/credential-shares.ts';
import { hasDeviceAccess } from '#lib/server/device-shares.ts';
import { platformOpenTo } from '#lib/server/job-platforms/access.ts';
import { checkPublicHttpUrl } from '#lib/server/net/public-url.ts';
import { DEMO_ADDRESS_REFUSED, isDemoAccount } from '#lib/server/utils/demo-account.ts';
import type { searchTaskUpdateSchema } from '#lib/server/validation/api-schemas.ts';
import { addAccount, bindAccountToProfile, deviceFitsAccount } from './accounts.ts';
import { type ImportTaskUser, type Refused, refuse } from './outcome.ts';
import { DEFAULT_SCHEDULE_HOUR, firstScheduledRun } from './schedule.ts';
import { lockTask, type TaskCondition, type Tx, unfinishedRuns } from './task-lock.ts';

const WAITS_ON_DEVICE =
	'This import is waiting to start on the device it was started for. Cancel it first, or ' +
	'change the device once it has run.';

export type ImportTaskChanges = z.infer<typeof searchTaskUpdateSchema>;

/** Only the fields that are there are written. */
export async function updateImportTask(
	searchTaskId: number,
	body: ImportTaskChanges,
	/**
	 * `isStaff` counts an admin who is acting as this user. `onlyIf`: what must hold
	 * of the task at the moment it is written.
	 */
	{ user, isStaff, onlyIf }: { user: ImportTaskUser; isStaff: boolean; onlyIf?: TaskCondition }
): Promise<{ ok: true } | Refused> {
	const searchTask = await db.query.search_tasks.findFirst({
		where: eq(search_tasks.id, searchTaskId),
		with: {
			profile: { columns: { user_id: true } },
			job_platform: { columns: { fetch_mode: true } }
		}
	});
	if (!searchTask) return refuse(404, 'Job search not found');
	if (searchTask.profile.user_id !== user.id) return refuse(403, 'Not authorized');

	const data: Partial<typeof search_tasks.$inferInsert> = {};

	if (body.note !== undefined) data.note = body.note || null;
	if (body.search_url !== undefined) {
		// Same navigation target the create action guards, reachable here too.
		if (body.search_url) {
			if (isDemoAccount(user) && body.search_url !== searchTask.search_url) {
				return refuse(403, DEMO_ADDRESS_REFUSED);
			}
			const verdict = checkPublicHttpUrl(body.search_url);
			if (!verdict.ok) return refuse(400, `That search URL can't be used: ${verdict.reason}`);
		}
		data.search_url = body.search_url || null;
	}
	if (body.search_term !== undefined) {
		data.search_term = body.search_term?.trim() || null;
	}
	if (body.search_location !== undefined) {
		data.search_location = body.search_location?.trim() || null;
	}
	if (body.search_places !== undefined) {
		data.search_places = body.search_places?.length ? body.search_places : null;
	}
	if (body.search_remote_anywhere !== undefined) {
		data.search_remote_anywhere = body.search_remote_anywhere;
	}
	if (body.search_filters !== undefined) {
		data.search_filters = body.search_filters;
	}
	if (body.is_active !== undefined) {
		data.is_active = body.is_active;
		// Record a deliberate pause. `auth-block` re-activates a task by itself
		// once a blocked login recovers, and that is guarded on this column being
		// null, so a task switched off by hand has to stay off. Cleared when the
		// user turns it back on.
		data.user_paused_at = body.is_active ? null : new Date();
		// Turning it back on is the user answering the "this needs you once"
		// notification, so retire the auth-block markers with it. Left set,
		// auto_disabled_at would keep showing the banner and keep the task
		// disabled after the user has explicitly re-armed it, and the notified
		// stamp would swallow the next warning.
		if (body.is_active) {
			data.auth_block_kind = null;
			data.auth_block_notified_at = null;
			data.auto_disabled_at = null;
		}
		data.date_updated = new Date();
	}
	if (body.platform_id !== undefined) {
		// Only a site this account may pick: a published one, its own, or one
		// this profile's tasks already use (job-platforms/access.ts).
		if (
			body.platform_id !== null &&
			body.platform_id !== searchTask.platform_id &&
			!(await platformOpenTo(body.platform_id, {
				userId: user.id,
				profileId: searchTask.profile_id,
				isAdmin: !!user.is_admin
			}))
		) {
			return refuse(400, 'That site is not available.');
		}
		data.platform_id = body.platform_id;
	}
	if (body.max_jobs !== undefined) data.max_jobs = body.max_jobs;
	if (body.skip_existing !== undefined) data.skip_existing = body.skip_existing;
	if (body.stop_after_duplicates !== undefined) {
		data.stop_after_duplicates = body.stop_after_duplicates;
	}
	if (body.skip_first !== undefined) data.skip_first = body.skip_first;
	if (body.login_mode !== undefined) data.login_mode = body.login_mode;
	if (body.browser_provider !== undefined) {
		// searchTaskUpdateSchema has already limited this to
		// TASK_BROWSER_PROVIDERS (or null). "local" is the dev Docker Chrome,
		// which the picker only offers where SJS_LOCAL_BROWSER_ALLOWED is set,
		// so hold the endpoint to the same rule; the create action does too.
		if (body.browser_provider === 'local' && !config.localBrowserAllowed) {
			return refuse(400, 'The local browser is not available on this server.');
		}
		data.browser_provider = body.browser_provider;
	}
	if (body.keep_minimized !== undefined) {
		data.keep_minimized = body.keep_minimized;
	}
	if (body.sjsbrowser_api_key !== undefined) {
		if (body.sjsbrowser_api_key !== null) {
			const canAccess = await hasDeviceAccess(body.sjsbrowser_api_key, user.id);
			if (!canAccess) {
				return refuse(403, "You don't have access to this device");
			}
		}
		data.sjsbrowser_api_key = body.sjsbrowser_api_key;
	}
	if (body.schedule_preferred_hour !== undefined) {
		data.schedule_preferred_hour = body.schedule_preferred_hour;
	}
	if (body.debug_screenshots !== undefined) {
		// Staff/admin gate: capturing screenshots after every browser action is
		// useful for debugging the scraper, but the capture path runs on shared
		// worker infrastructure and the resulting files surface in the
		// dashboard log view. Keep it behind a staff toggle for now.
		if (!isStaff) {
			return refuse(403, 'debug_screenshots is a staff-only setting');
		}
		data.debug_screenshots = body.debug_screenshots;
	}

	if (body.schedule_interval_hours !== undefined) {
		data.schedule_interval_hours = body.schedule_interval_hours;
	}
	const hour =
		body.schedule_preferred_hour ?? searchTask.schedule_preferred_hour ?? DEFAULT_SCHEDULE_HOUR;
	if (body.schedule_interval_hours === null) {
		data.next_scheduled_run = null;
	} else if (
		body.schedule_interval_hours !== undefined ||
		(body.schedule_preferred_hour !== undefined && searchTask.schedule_interval_hours)
	) {
		data.next_scheduled_run = await firstScheduledRun(
			user.id,
			hour,
			searchTask.job_platform?.fetch_mode
		);
	}

	// The account to sign in with: one typed here, one picked, or none.
	if (body.new_credential && searchTask.platform_id) {
		const added = await addAccount(user.id, searchTask.platform_id, body.new_credential.username);
		data.platform_profile_id = await bindAccountToProfile(
			searchTask.profile_id,
			searchTask.platform_id,
			added
		);
	} else if (body.platform_credential_id === null) {
		data.platform_profile_id = null;
	} else if (body.platform_credential_id !== undefined) {
		const cred = await db.query.platform_credentials.findFirst({
			where: eq(platform_credentials.id, body.platform_credential_id),
			columns: { id: true, platform_id: true, user_id: true }
		});
		if (!cred) return refuse(404, 'Credential not found');
		if (searchTask.platform_id && cred.platform_id !== searchTask.platform_id) {
			return refuse(400, 'Credential is for a different platform');
		}
		if (!(await hasCredentialAccess(cred.id, user.id))) {
			return refuse(403, "You don't have access to this credential");
		}
		data.platform_profile_id = await bindAccountToProfile(
			searchTask.profile_id,
			searchTask.platform_id,
			cred.id
		);
	}

	// Asked of the task as it will be, whichever of the two changed.
	const fit = await deviceFitsAccount(
		(data.platform_profile_id !== undefined
			? data.platform_profile_id
			: searchTask.platform_profile_id) ?? null,
		(data.sjsbrowser_api_key !== undefined
			? data.sjsbrowser_api_key
			: searchTask.sjsbrowser_api_key) ?? null,
		user.id
	);
	if (fit === 'needs_device') {
		return refuse(400, 'Shared credentials require a device owned by the credential owner');
	}
	if (fit === 'wrong_device') {
		return refuse(400, "This credential can only be used with the owner's devices");
	}

	if (Object.keys(data).length > 0) {
		const write = (to: Tx | typeof db) =>
			to.update(search_tasks).set(data).where(eq(search_tasks.id, searchTaskId));
		const device = data.sjsbrowser_api_key;
		if (!onlyIf && device === undefined) {
			await write(db);
			return { ok: true };
		}
		// A waiting run is counted on the device it was queued for, and would run on
		// the new one (SEC-075).
		const stands: TaskCondition = async (task, tx) => {
			const refused = await onlyIf?.(task, tx);
			if (refused || device === undefined || device === task.sjsbrowser_api_key) {
				return refused ?? null;
			}
			return (await unfinishedRuns(tx, searchTaskId)).includes('queued') ? WAITS_ON_DEVICE : null;
		};
		const refused = await db.transaction(async (tx) => {
			const reason = await lockTask(tx, searchTaskId, stands);
			if (!reason) await write(tx);
			return reason;
		});
		if (refused) return refuse(409, refused);
	}

	return { ok: true };
}
