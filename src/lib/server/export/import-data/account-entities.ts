/**
 * What only a full account export carries besides profiles.
 */
import { eq } from 'drizzle-orm';
import { freeSlug } from '#lib/server/posts/slug.ts';
import { relinkPostImages } from '#lib/server/posts/image-links.ts';
import { dbDirect } from '#lib/server/db/index.ts';
import { seeableJobByUrl } from '#lib/server/jobs/job-access.ts';
import {
	profiles,
	project_stories,
	cheat_sheets,
	posts,
	post_images,
	application_media,
	application_records,
	jobs
} from '#lib/server/db/schema.ts';
import { toDateString } from '#lib/tools/date-utils.ts';
import type { MediaLibraryIdMaps } from '../import-media-library';
import { legacyNoteEntries } from '../legacy-notes';
import { importJob, newJobImportContext } from '../import-jobs';
import { CHEAT_SHEET_COLUMNS, STORY_COLUMNS } from '../export-columns';
import { listOf, restored } from '../export-rows';
import { entityAtPosition } from '../entity-map';
import {
	importApplication,
	importTextHistory,
	type AccountWorkContext
} from '../import-account-work';
import { salaryFromExport, storedEmployed, storedFreelance } from '#lib/salary/settings.ts';
import type {
	ExportedApplication,
	ExportedCheatSheet,
	ExportedProjectStory,
	FullExportData
} from '../types';

export async function importFullAccountEntities(
	profileId: number,
	userId: string,
	data: FullExportData,
	mediaMaps: MediaLibraryIdMaps,
	work: AccountWorkContext
): Promise<{ applicationsImported: number; jobsImported: number }> {
	// Project stories, each with the project it is about and its earlier versions.
	for (const ps of listOf(data.project_stories) as ExportedProjectStory[]) {
		const about = entityAtPosition(ps?.about, work.created);
		const [story] = await dbDirect
			.insert(project_stories)
			.values({
				...restored(project_stories, STORY_COLUMNS, ps),
				profile_id: profileId,
				work_experience_project_id:
					about?.entity_type === 'work_experience_project' ? about.entity_id : null,
				side_project_id: about?.entity_type === 'side_project' ? about.entity_id : null,
				work_experience_id: about?.entity_type === 'work_experience' ? about.entity_id : null
			} as typeof project_stories.$inferInsert)
			.returning({ id: project_stories.id });
		await importTextHistory('story', story.id, ps?.history);
	}

	// Cheat sheets
	for (const cs of listOf(data.cheat_sheets) as ExportedCheatSheet[]) {
		const [sheet] = await dbDirect
			.insert(cheat_sheets)
			.values({
				...restored(cheat_sheets, CHEAT_SHEET_COLUMNS, cs),
				profile_id: profileId
			} as typeof cheat_sheets.$inferInsert)
			.returning({ id: cheat_sheets.id });
		await importTextHistory('cheat_sheet', sheet.id, cs?.history);
	}

	// Blog posts, every one as a draft: an imported profile publishes nothing
	// until its owner says so. The first publication date is kept, so
	// publishing one again dates it as before. Addresses are made free on this
	// profile, since the archive may come from a profile that still has them.
	for (const p of data.posts ?? []) {
		if (!p.title?.trim()) continue;
		// The body's pictures: the ones the library brought back, by new id.
		const images = (p.images ?? []).flatMap((source) => {
			const id = mediaMaps.renditions.get(source);
			return id ? [{ source, id }] : [];
		});
		const [inserted] = await dbDirect
			.insert(posts)
			.values({
				profile_id: profileId,
				title: p.title.trim().slice(0, 255),
				slug: await freeSlug(profileId, p.slug || p.title),
				summary: p.summary || null,
				content: relinkPostImages(p.content || null, images),
				status: p.published_at ? 'unpublished' : 'draft',
				published_at: p.published_at ? new Date(p.published_at) : null,
				date_created: p.date_created ? new Date(p.date_created) : new Date(),
				cover_id: p.cover ? (mediaMaps.renditions.get(p.cover) ?? null) : null,
				canonical_url: p.canonical_url || null,
				indexable: !!p.indexable,
				featured: !!p.featured,
				language: p.language || null
			})
			.returning({ id: posts.id });
		if (images.length) {
			await dbDirect
				.insert(post_images)
				.values(images.map((i) => ({ post_id: inserted.id, rendition_id: i.id })))
				.onConflictDoNothing();
		}
		await importTextHistory('post', inserted.id, p.history);
	}

	// Salary asks, in either shape: an export from before the salary split
	// carries an hourly base rate, converted here the way the migration did,
	// keeping the assumptions this profile already has (it never carried them).
	if (data.salary_settings) {
		const current = await dbDirect.query.profiles.findFirst({
			where: eq(profiles.id, profileId),
			columns: { salary_employed: true, salary_freelance: true }
		});
		const salary = salaryFromExport(data.salary_settings, {
			employed: storedEmployed(current?.salary_employed),
			freelance: storedFreelance(current?.salary_freelance)
		});
		await dbDirect
			.update(profiles)
			.set({
				salary_employed: salary.employed,
				salary_freelance: salary.freelance,
				salary_adjustments: salary.adjustments
			})
			.where(eq(profiles.id, profileId));
	}

	// Applications. Each points at a job: the one the payload carries whole
	// (import-jobs.ts), or for a payload from before that, one found by its
	// address or made from a title, a company and the address. Either is
	// marked created_manually when made, so it is not mistaken for a live scrape.
	const jobContext = newJobImportContext(profileId, userId);
	let applicationsImported = 0;

	// The payload lists them newest first. Oldest first here, so their ids
	// follow their age as they did where they came from.
	for (const app of (listOf(data.applications) as ExportedApplication[]).reverse()) {
		if (!app || typeof app !== 'object') continue;
		let jobId: number | null = null;
		// A payload is an uploaded file: only text is taken for these three.
		const text = (value: unknown) => (typeof value === 'string' && value ? value : null);
		const sourceUrl = text(app.source_url);
		const jobTitle = text(app.job_title);
		const company = text(app.company);

		if (app.job && typeof app.job === 'object') {
			jobId = await importJob(app.job, jobContext);
		} else if (sourceUrl) {
			// Only a posting this account may already see: one that one of its
			// own profiles holds. An application makes its
			// profile a holder, so reusing any row with this URL would let an
			// uploaded file open a job that is someone else's alone
			// (jobs/job-access.ts). Never a hand-entered job either way.
			jobId = await seeableJobByUrl(sourceUrl, userId);
		}

		if (jobId === null && (jobTitle || company || sourceUrl)) {
			const [createdJob] = await dbDirect
				.insert(jobs)
				.values({
					title: jobTitle,
					company,
					source_url: sourceUrl,
					created_manually: true,
					date_created: new Date()
				})
				.returning({ id: jobs.id });
			jobId = createdJob.id;
		}

		// The application and everything filed under it: letters and answers
		// with their histories, the stage history, the timeline with its files,
		// and the versions made for the job (import-account-work.ts).
		const createdApp = { id: await importApplication(app, jobId, work) };

		// Which picture went up on this platform, where the library came along.
		for (const record of app.media ?? []) {
			const renditionId = mediaMaps.renditions.get(record.rendition);
			const uploaded = toDateString(record.date_uploaded);
			if (!renditionId || !uploaded) continue;
			await dbDirect.insert(application_media).values({
				application_id: createdApp.id,
				rendition_id: renditionId,
				date_uploaded: uploaded,
				date_created: new Date()
			});
		}

		// Only an export written before notes moved to the timeline has these.
		for (const note of legacyNoteEntries(app.application_note)) {
			await dbDirect.insert(application_records).values({
				application_id: createdApp.id,
				record_type: 'note',
				...note,
				extraction_status: 'none'
			});
		}

		applicationsImported++;
	}

	// The jobs not applied to that the person chose to take along.
	let jobsImported = 0;
	for (const job of listOf(data.jobs)) {
		if ((await importJob(job, jobContext)) !== null) jobsImported++;
	}

	return { applicationsImported, jobsImported };
}
