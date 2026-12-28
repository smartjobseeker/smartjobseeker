/**
 * What stops one task from running, worked out from its row and its device.
 *
 * The start asks this and refuses, and the MCP read asks it and says so, which
 * is why it is one function: a task called ready there has to start here.
 */
import { config } from '#lib/server/config.ts';
import { getDeviceById, getPreferredDevice } from '#lib/server/sjs-browser-status.ts';
import {
	computeImportTaskBlockers,
	type ImportTaskBlocker,
	providerRequiresDevice
} from '#lib/import-tasks/readiness.ts';

export interface TaskToCheck {
	platform_id: number | null;
	search_url: string | null;
	browser_provider: string | null;
	sjsbrowser_api_key: number | null;
	job_platform: {
		name: string;
		url: string;
		status: string;
		search_page_url: string | null;
		login_page_url: string | null;
		fetch_mode: string;
	} | null;
}

/**
 * Whether the run needs a browser of the user's own. A feed site's run queries
 * the ATS corpus on the worker: no browser, so no device, and nothing to sign in
 * to (planning/ATS-FEEDS.md).
 */
export function needsDevice(task: TaskToCheck): boolean {
	return (
		task.job_platform?.fetch_mode !== 'feed' &&
		providerRequiresDevice(task.browser_provider, config.browserProvider)
	);
}

/** The connected device the task would run on, or null when it has none or needs none. */
export async function deviceForTask(task: TaskToCheck, userId: string) {
	if (!needsDevice(task)) return null;
	return task.sjsbrowser_api_key
		? getDeviceById(userId, task.sjsbrowser_api_key)
		: getPreferredDevice(userId);
}

export function taskBlockers(
	task: TaskToCheck,
	device: Awaited<ReturnType<typeof deviceForTask>>
): ImportTaskBlocker[] {
	return computeImportTaskBlockers({
		platformId: task.platform_id,
		platformName: task.job_platform?.name ?? null,
		taskSearchUrl: task.search_url,
		platformSearchPageUrl: task.job_platform?.search_page_url ?? null,
		platformUrl: task.job_platform?.url ?? null,
		platformLoginPageUrl: task.job_platform?.login_page_url ?? null,
		browserProvider: task.browser_provider,
		serverBrowserProvider: config.browserProvider,
		deviceConnected: !needsDevice(task) || !!device,
		deviceName: device?.apiKeyName,
		deviceOwnerOnly: !!device?.isShared && !!device.ownerOnly,
		deviceChosen: !!task.sjsbrowser_api_key,
		fetchMode: task.job_platform?.fetch_mode ?? null,
		platformStatus: task.job_platform?.status ?? null,
		browserImportAvailable: config.browserImport
	});
}
