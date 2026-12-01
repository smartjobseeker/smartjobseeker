/**
 * Export full account data (profile + all additional data)
 */

import { dbDirect } from '#lib/server/db/index.ts';
import { eq, asc } from 'drizzle-orm';
import {
	applications as applicationsTable,
	project_stories,
	cheat_sheets,
	posts,
	profiles
} from '#lib/server/db/schema.ts';
import { POST_COLUMNS } from './export-columns';
import { buildProfileExport } from './export-profile';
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
	ExportedSalarySettings,
	ExportedApplication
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
}> {
	// Start with profile data
	const {
		data: profileExport,
		documentFiles,
		templateAssets,
		libraryFiles
	} = await buildProfileExport(profileId, options);

	// Fetch additional data
	const [projectStoriesData, cheatSheetsData, postsData, profile, applications] = await Promise.all(
		[
			// Project stories
			dbDirect.query.project_stories.findMany({
				where: eq(project_stories.profile_id, profileId),
				columns: {
					sort: true,
					title: true,
					situation: true,
					task: true,
					action: true,
					result: true,
					reflection: true,
					category: true
				},
				orderBy: asc(project_stories.sort)
			}),

			// Cheat sheets
			dbDirect.query.cheat_sheets.findMany({
				where: eq(cheat_sheets.profile_id, profileId),
				columns: {
					sort: true,
					title: true,
					content: true
				},
				orderBy: asc(cheat_sheets.sort)
			}),

			// Blog posts
			dbDirect.query.posts.findMany({
				where: eq(posts.profile_id, profileId),
				with: { images: { columns: { rendition_id: true } } },
				columns: POST_COLUMNS,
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

			// Applications with related data
			dbDirect.query.applications.findMany({
				where: eq(applicationsTable.profile_id, profileId),
				with: {
					job: {
						columns: {
							title: true,
							company: true,
							source_url: true
						}
					},
					application_letters: {
						columns: {
							letter_type: true,
							title: true,
							content: true
						}
					},
					application_questions: {
						columns: {
							question: true,
							answer: true
						}
					},
					// Which picture went up on this platform: the rendition travels in
					// the media library, so a record is only worth carrying with it.
					application_media: {
						columns: { rendition_id: true, date_uploaded: true }
					}
				},
				orderBy: (t, { desc }) => desc(t.date_created)
			})
		]
	);

	// Transform project stories
	const exportedProjectStories: ExportedProjectStory[] = projectStoriesData.map((ps) => ({
		sort: ps.sort,
		title: ps.title || undefined,
		situation: ps.situation || undefined,
		task: ps.task || undefined,
		action: ps.action || undefined,
		result: ps.result || undefined,
		reflection: ps.reflection || undefined,
		category: ps.category || undefined
	}));

	// Transform cheat sheets
	const exportedCheatSheets: ExportedCheatSheet[] = cheatSheetsData.map((cs) => ({
		sort: cs.sort,
		title: cs.title || undefined,
		content: cs.content || undefined
	}));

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
		language: p.language || undefined
	}));

	// Transform salary settings
	const exportedSalarySettings: ExportedSalarySettings = {
		employed: storedEmployed(profile?.salary_employed),
		freelance: storedFreelance(profile?.salary_freelance),
		adjustments: normalizeAdjustments(profile?.salary_adjustments)
	};

	// Transform applications
	const exportedApplications: ExportedApplication[] = applications.map((app) => ({
		status: app.status || undefined,
		job_title: app.job?.title || undefined,
		company: app.job?.company || undefined,
		source_url: app.job?.source_url || undefined,
		// application_sent_date is a Drizzle date() column → already string YYYY-MM-DD.
		application_sent_date: app.application_sent_date || undefined,
		salary_expectation: app.salary_expectation ? Number(app.salary_expectation) : undefined,
		salary_currency: app.salary_currency || undefined,
		salary_period: app.salary_period || undefined,
		letters: app.application_letters.map(
			(l: { letter_type: string; title: string | null; content: string | null }) => ({
				type: l.letter_type || undefined,
				title: l.title || undefined,
				content: l.content || undefined
			})
		),
		questions: app.application_questions.map(
			(q: { question: string | null; answer: string | null }) => ({
				question: q.question || undefined,
				answer: q.answer || undefined
			})
		),
		media: profileExport.media_library
			? app.application_media.map((m) => ({
					rendition: m.rendition_id,
					date_uploaded: m.date_uploaded
				}))
			: undefined
	}));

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
		profile: profileExport.profile,
		project_stories: exportedProjectStories,
		cheat_sheets: exportedCheatSheets,
		posts: exportedPosts,
		salary_settings: exportedSalarySettings,
		applications: exportedApplications
	};

	return { data: exportData, documentFiles, templateAssets, libraryFiles };
}
