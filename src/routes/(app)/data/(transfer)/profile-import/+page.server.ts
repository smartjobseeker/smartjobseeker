import type { Actions, PageServerLoad } from './$types';
import { fail, redirect, isHttpError, isRedirect } from '@sveltejs/kit';
import { withinWriteBudget, WRITE_BUDGET_MESSAGE } from '#lib/server/middleware/write-budget.ts';
import { consumeUploadQuota, UPLOAD_LIMIT_MESSAGE } from '#lib/server/middleware/rate-limit.ts';
import { getSelectedProfileId } from '../../../profile/utils';
import {
	importExportData,
	validateExportData,
	isLegacyFormat,
	ImportArchiveTooLargeError,
	parseExportZip,
	importMediaFiles,
	importArchiveSettings,
	importSettings,
	SettingsImportRefused,
	validateSettingsExport,
	MAX_IMPORT_DATA_BYTES,
	type SettingsImportSummary,
	type ExportData
} from '#lib/server/export/index.ts';
import { importSlots, withImportTurn } from '#lib/server/export/import-slots.ts';
import { importProfileFromJson } from '#lib/server/profile/import-profile-json.ts';
import type { ExportedProfile } from '#lib/server/profile/export-profile-json.ts';
import { getProfileAsResumeData } from '#lib/server/resume/profile-to-resume-data.ts';
import { applyDiffToProfile, type DiffApplyPayload } from '#lib/server/resume/apply-diff.ts';
import { logImportEvent } from '#lib/server/import-log.ts';
import { recordStaffAccess } from '#lib/server/admin-access/request.ts';
import { profileQuotaFailure, withinProfileLimit } from '#lib/server/profile/quota.ts';
import { MATCH_CREDITS_ESTIMATE } from '#lib/server/billing/credits.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { desc } from 'drizzle-orm';
import { import_logs } from '#lib/server/db/schema.ts';

/**
 * What the settings import and the reviewed changes of a CV take: text, a few KB
 * of it. JSON takes many times its size in memory once parsed (SEC-008).
 */
const MAX_SMALL_JSON_BYTES = 1024 * 1024;

/** Restore a file into a profile: an overwrite as it is, a new one within the plan's limit. */
function restoring<T>(
	userId: string,
	overwriteProfileId: number | undefined,
	restore: () => Promise<T>
): Promise<T> {
	return overwriteProfileId ? restore() : withinProfileLimit(userId, restore);
}

/**
 * The search settings an export carries, applied to the profile a restore
 * just created. A replace leaves the profile's settings alone, as the page
 * promises. The profile is already written by now, so a failure here is
 * logged and the restore stands: the settings can still be imported on
 * their own afterwards.
 */
async function applySettingsToNewProfile(
	data: ExportData,
	profileId: number,
	overwriteProfileId: number | undefined,
	userId: string
): Promise<void> {
	if (overwriteProfileId || !data.settings) return;
	try {
		const summary = await importArchiveSettings(profileId, userId, data.settings);
		if (summary) {
			console.log(
				`[Import] Settings applied to profile ${profileId}: ${summary.tasksInserted} search tasks, ` +
					`match preferences ${summary.matchConfigUpdated ? 'set' : 'not in the file'}, ` +
					`${summary.directivesImported} directives`
			);
		}
	} catch (err) {
		console.error(`[Import] Settings not applied to profile ${profileId}:`, err);
	}
}

export const load: PageServerLoad = async (event) => {
	const layoutData = await event.parent();
	const profile = layoutData.selectedProfile;
	const user = layoutData.user;

	let currentProfileData = null;
	if (profile?.id) {
		try {
			currentProfileData = await getProfileAsResumeData(profile.id);
		} catch {
			// Profile may have no data yet
		}
	}

	// Load recent import logs for admins
	const isAdmin = (user as { is_admin?: boolean })?.is_admin || !!layoutData.adminUser;
	let importLogs: Array<{
		id: number;
		date_created: string;
		user_email: string | null;
		profile_id: number | null;
		event: string;
		file_name: string | null;
		file_format: string | null;
		doc_type: string | null;
		sections: unknown;
		changes: unknown;
		parsed_data: unknown;
		file_id: string | null;
		error: string | null;
	}> = [];

	if (isAdmin) {
		// Everyone's recent imports, with what was read out of each file: said
		// in the record of admin access, since this page is outside the admin
		// area and the hook does not know it shows them.
		await recordStaffAccess(event, { subject: 'import_logs' });
		try {
			const logs = await db.query.import_logs.findMany({
				orderBy: desc(import_logs.date_created),
				limit: 50
			});
			importLogs = logs.map((l) => ({
				...l,
				date_created: l.date_created.toISOString()
			}));
		} catch {
			// Table may not exist yet
		}
	}

	return {
		selectedProfileName: profile?.name || 'Current Profile',
		selectedProfileId: profile?.id,
		currentProfileData,
		importLogs,
		// What matching one imported job costs; null where credits are not counted.
		matchCredits: MATCH_CREDITS_ESTIMATE
	};
};

/**
 * Take what an export's text comes to from the account's budget for text. The
 * request was counted by its own size, and a zip of a few KB can hold 30 MB, all
 * of which becomes rows (SEC-107).
 */
function roomFor(userId: string, data: unknown, texts?: Map<string, string>): Promise<boolean> {
	let bytes = Buffer.byteLength(JSON.stringify(data));
	for (const text of texts?.values() ?? []) bytes += Buffer.byteLength(text);
	return withinWriteBudget(userId, Math.ceil(bytes / 1024));
}

export const actions: Actions = {
	import: async ({ request, locals, cookies }) =>
		withImportTurn(locals.user?.id, async () => {
			const user = locals.user;
			if (!user) {
				return fail(401, { error: 'Not authenticated' });
			}

			const formData = await request.formData();
			const file = formData.get('file') as File | null;
			const importMode = formData.get('importMode') as string;

			if (!file || file.size === 0) {
				return fail(400, { error: 'Please select a file to import' });
			}
			if ((await consumeUploadQuota(user.id)) !== null) {
				return fail(429, { error: UPLOAD_LIMIT_MESSAGE });
			}

			const isZip = file.name.endsWith('.zip') || file.type === 'application/zip';
			const isJson = file.name.endsWith('.json') || file.type === 'application/json';

			if (!isZip && !isJson) {
				return fail(400, { error: 'Please upload a JSON or ZIP file' });
			}

			const MAX_SIZE = 100 * 1024 * 1024; // 100MB for ZIP files with media
			if (file.size > MAX_SIZE) {
				return fail(400, { error: 'File is too large. Maximum size is 100MB.' });
			}
			if (!isZip && file.size > MAX_IMPORT_DATA_BYTES) {
				const max = MAX_IMPORT_DATA_BYTES / (1024 * 1024);
				return fail(400, { error: `File is too large. A JSON file can be ${max}MB at most.` });
			}

			let overwriteProfileId: number | undefined;
			if (importMode === 'overwrite') {
				const selectedId = await getSelectedProfileId(cookies, user.id);
				if (!selectedId) {
					return fail(400, { error: 'No profile selected to overwrite' });
				}
				overwriteProfileId = selectedId;
			} else {
				// Only a new profile counts against the plan; overwriting one does not.
				const refused = await profileQuotaFailure(user.id);
				if (refused) return refused;
			}

			const release = await importSlots.take();
			try {
				if (isZip) {
					// Handle ZIP import (v2.0 format with media)
					const buffer = Buffer.from(await file.arrayBuffer());
					const {
						data,
						mediaFiles,
						documentTexts,
						templateAssets,
						libraryFiles,
						applicationFiles,
						storedBytes
					} = await parseExportZip(buffer);

					if (!validateExportData(data)) {
						return fail(400, { error: 'Invalid export format in ZIP file' });
					}
					if (!(await roomFor(user.id, data, documentTexts))) {
						return fail(429, { error: WRITE_BUDGET_MESSAGE });
					}
					// The person may leave out the jobs they did not apply to, each of
					// which would be matched (and charged for) on this side. The ones
					// behind applications always come along.
					if (formData.get('jobs') === 'applied' && data.scope === 'full') {
						data.jobs = [];
					}

					// Import data (document text comes from the archive, so it is passed in)
					const result = await restoring(user.id, overwriteProfileId, () =>
						importExportData(data, user.id, {
							overwriteProfileId,
							documentTexts,
							templateAssets,
							libraryFiles,
							applicationFiles,
							// All of it counts against the plan, and one that does not fit
							// leaves nothing behind.
							storedBytes
						})
					);

					// Import media files if present
					if (data.has_media && data.media_files) {
						const mediaResult = await importMediaFiles(
							mediaFiles,
							data.media_files,
							result.profileId,
							result.mediaPathMapping,
							result.librarySlots
						);

						if (mediaResult.failed > 0) {
							console.warn('Some media files failed to import:', mediaResult.errors);
						}
					}

					await applySettingsToNewProfile(data, result.profileId, overwriteProfileId, user.id);

					console.log(
						`[Import] Archive restored into profile ${result.profileId}: ` +
							`${data.media_files?.length ?? 0} media, ${result.documentsImported} documents, ` +
							`${result.translationsImported} translations, ${result.templatesImported} templates, ` +
							`${result.applicationsImported} applications, ${result.jobsImported} other jobs`
					);

					redirect(302, `/home?profile=${result.profileId}`);
				} else {
					// Handle JSON import
					const text = await file.text();
					let data: unknown;

					try {
						data = JSON.parse(text);
					} catch {
						return fail(400, { error: 'Invalid JSON file' });
					}

					if (!(await roomFor(user.id, data))) {
						return fail(429, { error: WRITE_BUDGET_MESSAGE });
					}

					// Check format version
					if (validateExportData(data)) {
						// v2.0 format
						const exported = data as ExportData;
						if (formData.get('jobs') === 'applied' && exported.scope === 'full') {
							exported.jobs = [];
						}
						const result = await restoring(user.id, overwriteProfileId, () =>
							importExportData(exported, user.id, {
								overwriteProfileId
							})
						);
						await applySettingsToNewProfile(
							data as ExportData,
							result.profileId,
							overwriteProfileId,
							user.id
						);
						redirect(302, `/home?profile=${result.profileId}`);
					} else if (isLegacyFormat(data)) {
						// Legacy v1.0 format - use old import function
						const legacyData = data as ExportedProfile;

						if (!legacyData.profile) {
							return fail(400, {
								error: 'Invalid export format: missing profile data'
							});
						}

						const result = await restoring(user.id, overwriteProfileId, () =>
							importProfileFromJson(legacyData, user.id, {
								overwriteProfileId
							})
						);
						redirect(302, `/home?profile=${result.profileId}`);
					} else {
						return fail(400, {
							error: 'Invalid export format: unrecognized structure'
						});
					}
				}
			} catch (e) {
				// Re-throw redirects - they're not errors
				if (isRedirect(e)) {
					throw e;
				}
				// Over one of the plan's limits, with nothing changed.
				if (isHttpError(e)) return fail(e.status, { error: e.body.message });
				if (e instanceof ImportArchiveTooLargeError) return fail(413, { error: e.message });
				console.error('Import failed:', e);
				const message = e instanceof Error ? e.message : 'Import failed';
				return fail(500, { error: message });
			} finally {
				release();
			}
		}),

	applyDiff: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Not authenticated' });
		}

		const selectedId = await getSelectedProfileId(cookies, user.id);
		if (!selectedId) {
			return fail(400, { error: 'No profile selected' });
		}

		const formData = await request.formData();
		const payloadJson = formData.get('payload') as string;

		if (!payloadJson) {
			return fail(400, { error: 'No diff payload provided' });
		}
		if ((await consumeUploadQuota(user.id)) !== null) {
			return fail(429, { error: UPLOAD_LIMIT_MESSAGE });
		}
		if (Buffer.byteLength(payloadJson) > MAX_SMALL_JSON_BYTES) {
			return fail(400, { error: 'These changes are too large. Maximum size is 1MB.' });
		}

		let payload: DiffApplyPayload;
		try {
			payload = JSON.parse(payloadJson);
		} catch {
			return fail(400, { error: 'Invalid diff payload' });
		}

		await logImportEvent(user, 'apply', { profileId: selectedId, payload });

		try {
			await applyDiffToProfile(selectedId, user.id, payload);
		} catch (e) {
			const message = e instanceof Error ? e.message : 'Failed to apply changes';
			await logImportEvent(user, 'apply_error', { profileId: selectedId, error: message }).catch(
				() => {}
			);
			return fail(500, { error: message });
		}

		redirect(302, `/home?profile=${selectedId}`);
	},

	// Keep legacy action for backwards compatibility
	importJson: async ({ request, locals, cookies }) =>
		withImportTurn(locals.user?.id, async () => {
			const user = locals.user;
			if (!user) {
				return fail(401, { error: 'Not authenticated' });
			}

			const formData = await request.formData();
			const file = formData.get('file') as File | null;
			const importMode = formData.get('importMode') as string;

			if (!file || file.size === 0) {
				return fail(400, { error: 'Please select a JSON file to import' });
			}
			if ((await consumeUploadQuota(user.id)) !== null) {
				return fail(429, { error: UPLOAD_LIMIT_MESSAGE });
			}

			if (!file.name.endsWith('.json') && file.type !== 'application/json') {
				return fail(400, { error: 'Please upload a JSON file' });
			}

			const MAX_SIZE = 10 * 1024 * 1024;
			if (file.size > MAX_SIZE) {
				return fail(400, { error: 'File is too large. Maximum size is 10MB.' });
			}

			const release = await importSlots.take();
			try {
				let data: ExportedProfile;
				try {
					const text = await file.text();
					data = JSON.parse(text);
				} catch {
					return fail(400, { error: 'Invalid JSON file' });
				}

				if (!data.profile) {
					return fail(400, {
						error: 'Invalid export format: missing profile data'
					});
				}

				if (importMode !== 'overwrite') {
					const refused = await profileQuotaFailure(user.id);
					if (refused) return refused;
				}

				let result: { profileId: number; profileName: string };
				try {
					if (importMode === 'overwrite') {
						const profileId = await getSelectedProfileId(cookies, user.id);
						if (!profileId) {
							return fail(400, { error: 'No profile selected to overwrite' });
						}
						result = await importProfileFromJson(data, user.id, {
							overwriteProfileId: profileId
						});
					} else {
						result = await withinProfileLimit(user.id, () => importProfileFromJson(data, user.id));
					}
				} catch (e) {
					if (isHttpError(e)) return fail(e.status, { error: e.body.message });
					const message = e instanceof Error ? e.message : 'Import failed';
					return fail(500, { error: message });
				}

				redirect(302, `/home?profile=${result.profileId}`);
			} finally {
				release();
			}
		}),

	/**
	 * Search settings on their own (the settings-only export), applied to the
	 * selected profile. Until 2026-12-20 a page of its own, /data/settings-import.
	 * Its results use keys of their own, apart from the import of a profile.
	 */
	importSettings: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) return fail(401, { settingsError: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { settingsError: 'No profile selected' });

		const formData = await request.formData();
		const file = formData.get('file');
		if (!(file instanceof File) || file.size === 0) {
			return fail(400, { settingsError: 'No file uploaded' });
		}
		if ((await consumeUploadQuota(user.id)) !== null) {
			return fail(429, { settingsError: UPLOAD_LIMIT_MESSAGE });
		}
		if (file.size > MAX_SMALL_JSON_BYTES) {
			return fail(400, {
				settingsError: 'File is too large for a settings export, which is 1MB at most.'
			});
		}

		let parsed: unknown;
		try {
			parsed = JSON.parse(await file.text());
		} catch {
			return fail(400, { settingsError: 'Could not parse file as JSON' });
		}

		if (!validateSettingsExport(parsed)) {
			return fail(400, { settingsError: 'Not a settings export.' });
		}

		let summary: SettingsImportSummary;
		try {
			summary = await importSettings(profileId, user.id, parsed, {
				replaceExistingTasks: formData.get('replaceExistingTasks') === 'on',
				applyMatchConfig: formData.get('applyMatchConfig') === 'on',
				applyEmailDigest: formData.get('applyEmailDigest') === 'on',
				applySalary: formData.get('applySalary') === 'on',
				applyDirectives: formData.get('applyDirectives') === 'on'
			});
		} catch (err) {
			if (err instanceof SettingsImportRefused) return fail(409, { settingsError: err.message });
			console.error('Settings import failed:', err);
			return fail(500, {
				settingsError: err instanceof Error ? err.message : 'Import failed'
			});
		}

		return { summary };
	}
};
