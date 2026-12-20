/**
 * Export full account data (profile + all additional data)
 */

import { dbDirect } from '#lib/server/db/index.ts';
import { eq, asc } from 'drizzle-orm';
import { project_stories, cheat_sheets, posts, profiles } from '#lib/server/db/schema.ts';
import { CHEAT_SHEET_COLUMNS, POST_COLUMNS, STORY_COLUMNS } from './export-columns';
import { buildProfileExport } from './export-profile';
import {
	buildApplicationExport,
	buildConversationExport,
	textHistory
} from './export-account-work';
import { buildJobsExport } from './export-jobs';
import { entityPosition } from './entity-map';
import { carried } from './export-rows';
import { normalizeAdjustments, storedEmployed, storedFreelance } from '#lib/salary/settings.ts';
import type {
	ArchiveFilePayload,
	DocumentFilePayload,
	ExportContentOptions,
	TemplateAssetPayload,
	FullExportData,
	ExportedProjectStory,
	ExportedCheatSheet,
	ExportedPost,
	ExportedSalarySettings
} from './types';

/**
 * Build full account export data
 */
export async function buildFullExport(
	profileId: number,
	options: ExportContentOptions = {}
): Promise<{
	data: FullExportData;
	documentFiles: DocumentFilePayload[];
	templateAssets: TemplateAssetPayload[];
	libraryFiles: ArchiveFilePayload[];
	/** What is attached to the applications; in the archive beside the library. */
	applicationFiles: ArchiveFilePayload[];
}> {
	// Start with profile data
	const {
		data: profileExport,
		documentFiles,
		templateAssets,
		libraryFiles,
		entityPositions
	} = await buildProfileExport(profileId, options);

	// The jobs: the ones applied to travel with their applications, the rest as
	// the person chose (export-jobs.ts).
	const jobs = await buildJobsExport(profileId, options.jobs);

	// Fetch additional data
	const [projectStoriesData, cheatSheetsData, postsData, profile, work, conversations] =
		await Promise.all([
			// Project stories
			dbDirect.query.project_stories.findMany({
				where: eq(project_stories.profile_id, profileId),
				orderBy: asc(project_stories.sort)
			}),

			// Cheat sheets
			dbDirect.query.cheat_sheets.findMany({
				where: eq(cheat_sheets.profile_id, profileId),
				orderBy: asc(cheat_sheets.sort)
			}),

			// Blog posts. The id is read for the history and stays out of the payload.
			dbDirect.query.posts.findMany({
				where: eq(posts.profile_id, profileId),
				with: { images: { columns: { rendition_id: true } } },
				columns: { ...POST_COLUMNS, id: true },
				orderBy: asc(posts.date_created)
			}),

			// Profile salary settings
			dbDirect.query.profiles.findFirst({
				where: eq(profiles.id, profileId),
				columns: {
					salary_employed: true,
					salary_freelance: true,
					salary_adjustments: true
				}
			}),

			// Applications, with everything filed under them
			buildApplicationExport(profileId, entityPositions, {
				// The same switch the media library goes by: an archive, not data only.
				withFiles: !!options.includeMedia,
				withMediaLibrary: !!profileExport.media_library,
				jobs: jobs.forApplications
			}),

			buildConversationExport(profileId)
		]);

	// Stories, each with the project it is about and its earlier versions.
	const exportedProjectStories: ExportedProjectStory[] = [];
	for (const story of projectStoriesData) {
		const about = story.work_experience_project_id
			? entityPosition('work_experience_project', story.work_experience_project_id, entityPositions)
			: story.side_project_id
				? entityPosition('side_project', story.side_project_id, entityPositions)
				: story.work_experience_id
					? entityPosition('work_experience', story.work_experience_id, entityPositions)
					: null;
		exportedProjectStories.push({
			...carried(story, STORY_COLUMNS),
			...(about ? { about } : {}),
			history: await textHistory('story', story.id)
		});
	}

	const exportedCheatSheets: ExportedCheatSheet[] = [];
	for (const sheet of cheatSheetsData) {
		exportedCheatSheets.push({
			...carried(sheet, CHEAT_SHEET_COLUMNS),
			history: await textHistory('cheat_sheet', sheet.id)
		});
	}

	const postHistories = new Map<number, Awaited<ReturnType<typeof textHistory>>>();
	for (const p of postsData) postHistories.set(p.id, await textHistory('post', p.id));

	// Transform posts. A cover travels only with the media library it is in.
	const exportedPosts: ExportedPost[] = postsData.map((p) => ({
		title: p.title,
		slug: p.slug,
		summary: p.summary || undefined,
		content: p.content || undefined,
		status: p.status,
		published_at: p.published_at?.toISOString() ?? null,
		date_created: p.date_created?.toISOString() ?? null,
		cover: profileExport.media_library ? p.cover_id : null,
		images: profileExport.media_library ? p.images.map((i) => i.rendition_id) : undefined,
		canonical_url: p.canonical_url || undefined,
		indexable: p.indexable,
		featured: p.featured,
		language: p.language || undefined,
		history: postHistories.get(p.id)
	}));

	// Transform salary settings
	const exportedSalarySettings: ExportedSalarySettings = {
		employed: storedEmployed(profile?.salary_employed),
		freelance: storedFreelance(profile?.salary_freelance),
		adjustments: normalizeAdjustments(profile?.salary_adjustments)
	};

	// Build full export data
	const exportData: FullExportData = {
		version: '2.0',
		exported_at: new Date().toISOString(),
		scope: 'full',
		has_media: profileExport.has_media,
		has_documents: profileExport.has_documents,
		documents: profileExport.documents,
		translations: profileExport.translations,
		resume_templates: profileExport.resume_templates,
		media_library: profileExport.media_library,
		settings: profileExport.settings,
		profile: profileExport.profile,
		project_stories: exportedProjectStories,
		cheat_sheets: exportedCheatSheets,
		posts: exportedPosts,
		salary_settings: exportedSalarySettings,
		applications: work.applications,
		jobs: jobs.others,
		assistant_conversations: conversations
	};

	return {
		data: exportData,
		documentFiles,
		templateAssets,
		libraryFiles,
		applicationFiles: work.files
	};
}
