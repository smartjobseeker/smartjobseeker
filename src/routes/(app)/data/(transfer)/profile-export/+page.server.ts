import { exportSlots } from '#lib/server/export/import-slots.ts';
import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq, and, count, desc, sum } from 'drizzle-orm';
import {
	match_config,
	media_items,
	profile_document_projects,
	profile_exports,
	search_tasks
} from '#lib/server/db/schema.ts';
import { getSelectedProfileId } from '../../../profile/utils';
import {
	createProfileExport,
	dropOlderDataExports,
	KEPT_DATA_EXPORTS
} from '#lib/server/profile/exports.ts';
import { consumeUploadQuota } from '#lib/server/middleware/rate-limit.ts';
import { buildExportUrl } from '#lib/server/utils/export-url-builder.ts';
import {
	buildProfileExport,
	buildFullExport,
	createExportZip,
	getProfileName,
	type ExportScope
} from '#lib/server/export/index.ts';
import { countExportableJobs } from '#lib/server/export/export-jobs.ts';
import { MATCH_CREDITS_ESTIMATE } from '#lib/server/billing/credits.ts';
import type { ExportJobsChoice } from '#lib/server/export/types.ts';

const JOBS_CHOICES: readonly ExportJobsChoice[] = ['applied', 'kept', 'all'];

/**
 * What the archive will actually contain, so the page can say so before the
 * user clicks. An absent category is invisible otherwise — which is how
 * uploaded documents went unnoticed as a gap in the export for so long.
 */
async function summarizeExportContents(profileId: number) {
	const [documents, library, jobs, tasks, matchConfig] = await Promise.all([
		db
			.select({ value: count(), bytes: sum(profile_document_projects.total_bytes) })
			.from(profile_document_projects)
			.where(eq(profile_document_projects.profile_id, profileId)),
		// The media library: every picture in it travels, original and all.
		db.select({ value: count() }).from(media_items).where(eq(media_items.profile_id, profileId)),
		// The jobs beside the applied ones, under each choice the page offers.
		countExportableJobs(profileId),
		// The search settings (ExportEnvelope.settings).
		db.select({ value: count() }).from(search_tasks).where(eq(search_tasks.profile_id, profileId)),
		db.query.match_config.findFirst({
			where: eq(match_config.profile_id, profileId),
			columns: { id: true }
		})
	]);

	return {
		mediaCount: library[0]?.value ?? 0,
		documentCount: documents[0]?.value ?? 0,
		// Extracted text bytes — the uncompressed size documents add to the ZIP.
		documentBytes: Number(documents[0]?.bytes ?? 0),
		appliedJobCount: jobs.applied,
		keptJobCount: jobs.kept,
		allJobCount: jobs.all,
		taskCount: tasks[0]?.value ?? 0,
		hasMatchConfig: !!matchConfig,
		// What matching one job costs where the archive is imported, as far as
		// this instance knows; null where credits are not counted.
		matchCredits: MATCH_CREDITS_ESTIMATE
	};
}

export const load: PageServerLoad = async ({ parent }) => {
	const layoutData = await parent();

	if (!layoutData.selectedProfile) {
		redirect(302, '/home');
	}

	const [exports, contents] = await Promise.all([
		db.query.profile_exports.findMany({
			where: and(
				eq(profile_exports.profile_id, layoutData.selectedProfile.id),
				eq(profile_exports.export_type, 'structured_data')
			),
			with: {
				file: true
			},
			orderBy: desc(profile_exports.date_created)
		}),
		summarizeExportContents(layoutData.selectedProfile.id)
	]);

	return {
		exports,
		keptExports: KEPT_DATA_EXPORTS,
		contents,
		profileId: layoutData.selectedProfile.id,
		profileName: layoutData.selectedProfile.name
	};
};

export const actions: Actions = {
	export: async ({ request, locals, cookies }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Not authenticated' });
		}

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) {
			return fail(400, { error: 'No profile selected' });
		}
		// Not an upload, but it fills the same disk (SEC-021).
		if ((await consumeUploadQuota(user.id)) !== null) {
			return fail(429, {
				error: 'You have made a lot of exports in a short time. Please try again later.'
			});
		}

		const formData = await request.formData();
		const scope = (formData.get('scope') as ExportScope) || 'profile';
		// ZIP is the complete export and the default; JSON is the opt-in
		// structured-data-only variant.
		const format = formData.get('format') === 'json' ? 'json' : 'zip';
		// Documents can be large, so they are the one thing worth opting out of.
		const includeDocuments = format === 'zip' && formData.get('includeDocuments') !== 'false';
		// Which jobs travel beside the applied ones; the ones added or saved unless
		// the person chose otherwise.
		const asked = formData.get('jobs');
		const jobs = JOBS_CHOICES.find((choice) => choice === asked) ?? 'kept';
		// The search settings travel unless the person unticked them.
		const includeSettings = formData.get('includeSettings') !== 'false';

		const release = await exportSlots.take();
		try {
			// Build export data
			const options = { includeMedia: format === 'zip', includeDocuments, jobs, includeSettings };
			const built =
				scope === 'full'
					? await buildFullExport(profileId, options)
					: await buildProfileExport(profileId, options);
			const { data: exportData, documentFiles, templateAssets, libraryFiles } = built;
			// What is attached to the applications: the files on their timelines
			// and the CVs that were sent. Only the full account has any.
			const applicationFiles = 'applicationFiles' in built ? built.applicationFiles : [];

			const profileName = await getProfileName(profileId);

			let buffer: Buffer;
			let filename: string;
			let fileType: 'zip' | 'json';

			if (format === 'zip') {
				buffer = await createExportZip(exportData, documentFiles, templateAssets, [
					...libraryFiles,
					...applicationFiles
				]);
				filename = `${profileName}-${scope}.zip`;
				fileType = 'zip';
			} else {
				const jsonString = JSON.stringify(exportData, null, 2);
				buffer = Buffer.from(jsonString, 'utf-8');
				filename = `${profileName}-${scope}-data-only.json`;
				fileType = 'json';
			}

			const sourceUrl = buildExportUrl({
				route: `api/profile/${profileId}/export`
			});

			const scopeLabel = scope === 'full' ? 'Full account' : 'Profile';
			const contentsLabel =
				format === 'json'
					? ' (data only)'
					: ` (${exportData.media_library?.items.length ?? 0} media, ${exportData.documents?.length ?? 0} documents)`;

			await createProfileExport({
				profileId,
				fileBuffer: buffer,
				filename,
				fileType,
				exportType: 'structured_data',
				exportFormat: `${scope}_${fileType}`,
				description: `${scopeLabel} export${contentsLabel} for ${profileName}`,
				sourceUrl
			});
			// The export is made either way.
			await dropOlderDataExports(profileId).catch((err) =>
				console.error('Could not remove older exports:', err)
			);

			return { success: true };
		} catch (error) {
			console.error('Export failed:', error);
			return fail(500, {
				error: error instanceof Error ? error.message : 'Export failed'
			});
		} finally {
			release();
		}
	}
};
