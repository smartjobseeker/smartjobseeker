import type { Actions, PageServerLoad } from './$types';
import { fail, isHttpError, redirect } from '@sveltejs/kit';
import { consumeUploadQuota, UPLOAD_LIMIT_MESSAGE } from '#lib/server/middleware/rate-limit.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { profile_versions, profiles } from '#lib/server/db/schema.ts';
import { deleteFile, uploadFile } from '#lib/server/files.ts';
import { storageQuotaFailure } from '#lib/server/uploads/storage-quota-failure.ts';
import { checkSpecialCategoriesConsent } from '#lib/server/legal/special-categories.ts';
import {
	createProfileFromResume,
	extractTextFromFile,
	getFormatName,
	isSupportedMimeType,
	mapJsonResumeToInternal,
	parseResumeWithLLM,
	type ResumeData,
	validateJsonResume
} from '#lib/server/resume/index.ts';
import { cvUploadTitle, ownUploadedCv } from '#lib/server/resume/source-cv.ts';
import { importSlots, withImportTurn } from '#lib/server/export/import-slots.ts';
import { importProfileFromJson } from '#lib/server/profile/import-profile-json.ts';
import { exportProfile } from '#lib/server/profile/export.ts';
import { profileQuotaFailure, withinProfileLimit } from '#lib/server/profile/quota.ts';
import { getBalance, outOfCreditsMessage } from '#lib/server/billing/credits.ts';
import type { ExportedProfile } from '#lib/server/profile/export-profile-json.ts';

/** What reading a CV costs, as /api/resume/parse asks. */
const RESUME_PARSE_CREDITS = 3;

/** A CV as the review step posts it back: text, and never near this. Parsing takes many times it. */
const MAX_RESUME_DATA_CHARS = 1024 * 1024;

export const load: PageServerLoad = async ({ parent }) => {
	await parent();
	return {};
};

export const actions: Actions = {
	/**
	 * Upload CV/resume and parse with LLM
	 */
	upload: async ({ request, locals }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Not authenticated' });
		}

		// Before the parse, not only before the insert: the parse is an LLM call
		// the user pays for, and its only use is a profile they could not save.
		const refused = await profileQuotaFailure(user.id);
		if (refused) return refused;

		const formData = await request.formData();
		const file = formData.get('file') as File | null;

		if (!file || file.size === 0) {
			return fail(400, { error: 'Please select a file to upload' });
		}
		if ((await consumeUploadQuota(user.id)) !== null) {
			return fail(429, { error: UPLOAD_LIMIT_MESSAGE });
		}

		// Before anything reads or stores the file (legal/special-categories.ts).
		const noConsent = await checkSpecialCategoriesConsent(user.id, !!locals.adminUser, formData);
		if (noConsent) return fail(403, { error: noConsent });

		// Validate file size (10MB max)
		const MAX_SIZE = 10 * 1024 * 1024;
		if (file.size > MAX_SIZE) {
			return fail(400, { error: 'File is too large. Maximum size is 10MB.' });
		}

		// Handle JSON Resume files
		if (file.type === 'application/json' || file.name.endsWith('.json')) {
			try {
				const text = await file.text();
				const jsonData = JSON.parse(text);

				validateJsonResume(jsonData);
				const parsedData = mapJsonResumeToInternal(jsonData);

				return {
					success: true,
					parsedData,
					fileName: file.name,
					fileFormat: 'JSON Resume'
				};
			} catch (error) {
				const message = error instanceof Error ? error.message : 'Failed to parse JSON Resume file';
				return fail(400, { error: message });
			}
		}

		// Validate file type
		if (!isSupportedMimeType(file.type)) {
			return fail(400, {
				error: `Unsupported file type: ${file.type}. Please upload a PDF, DOCX, or HTML file.`
			});
		}

		// The CV is kept as the profile's source, so it counts against storage.
		const full = await storageQuotaFailure(user.id, file.size);
		if (full) return full;

		// Not `requireCredits`, which answers with an error page: the form shows
		// this, and a profile can still be made by hand. JSON, above, is free.
		const balance = await getBalance(user.id);
		if (balance.available < RESUME_PARSE_CREDITS) {
			return fail(403, { error: outOfCreditsMessage(balance) });
		}

		let fileId: string | undefined;

		try {
			// Read file into buffer
			const arrayBuffer = await file.arrayBuffer();
			const buffer = Buffer.from(arrayBuffer);

			// Upload file
			const uploadResult = await uploadFile({
				filename: file.name,
				buffer,
				title: cvUploadTitle(user),
				description: 'CV/Resume uploaded during profile creation'
			});
			fileId = uploadResult.id;

			// Extract text from file
			const text = await extractTextFromFile(buffer, file.type);

			// Parse with LLM
			const parsedData = await parseResumeWithLLM(text, user.id);

			return {
				success: true,
				parsedData,
				fileId,
				fileName: file.name,
				fileFormat: getFormatName(file.type)
			};
		} catch (error) {
			// Clean up uploaded file if parsing failed
			if (fileId) {
				try {
					await deleteFile(fileId);
				} catch {
					// Ignore cleanup errors
				}
			}

			const message = error instanceof Error ? error.message : 'Failed to parse resume';
			return fail(400, { error: message });
		}
	},

	/**
	 * Create profile from parsed resume data
	 */
	create: async ({ request, locals }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Not authenticated' });
		}

		const formData = await request.formData();
		const dataJson = formData.get('data') as string;
		const fileId = formData.get('fileId') as string | null;

		if (!dataJson) {
			return fail(400, { error: 'No resume data provided' });
		}
		if (dataJson.length > MAX_RESUME_DATA_CHARS) {
			return fail(400, { error: 'That is more text than a CV can hold.' });
		}

		let data: ResumeData;
		try {
			data = JSON.parse(dataJson);
		} catch {
			return fail(400, { error: 'Invalid resume data format' });
		}

		if (!data.basics || !data.basics.name?.trim()) {
			return fail(400, { error: 'Name is required' });
		}

		const refused = await profileQuotaFailure(user.id);
		if (refused) return refused;

		let result;
		try {
			result = await createProfileFromResume(data, user.id, await ownUploadedCv(fileId, user));
		} catch (e) {
			if (isHttpError(e)) return fail(e.status, { error: e.body.message });
			console.error('[create] error:', e);
			const message = e instanceof Error ? e.message : 'Profile creation failed';
			return fail(500, { error: message });
		}

		if (!result.success) {
			return fail(400, { error: result.message });
		}

		if (result.errors && result.errors.length > 0) {
			console.warn('[create] import warnings:', result.errors);
		}

		redirect(303, `/profile/start?profile=${result.profileId}&created=true`);
	},

	/**
	 * Simple manual profile creation
	 */
	manual: async ({ request, locals }) => {
		const user = locals.user;
		if (!user) {
			return fail(401, { error: 'Not authenticated' });
		}

		const formData = await request.formData();
		const name = formData.get('name') as string;
		const title = formData.get('title') as string;

		if (!name || name.trim().length === 0) {
			return fail(400, { error: 'Name is required', name, title });
		}

		const refused = await profileQuotaFailure(user.id);
		if (refused) return refused;

		// Generate a slug from the name
		const slug = name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/(^-|-$)/g, '');

		// Ensure slug is unique
		let slugSuffix = 0;
		let finalSlug = slug;
		while (true) {
			const existing = await db.query.profiles.findFirst({
				where: eq(profiles.slug, finalSlug)
			});
			if (!existing) break;
			slugSuffix++;
			finalSlug = `${slug}-${slugSuffix}`;
		}

		// Create the profile
		let profile: typeof profiles.$inferSelect;
		try {
			[profile] = await withinProfileLimit(user.id, () =>
				db
					.insert(profiles)
					.values({
						name: name.trim(),
						title: title?.trim() || null,
						slug: finalSlug,
						user_id: user.id,
						is_default: false
					})
					.returning()
			);
		} catch (e) {
			if (isHttpError(e)) return fail(e.status, { error: e.body.message, name, title });
			throw e;
		}

		// Create a default Resume / CV version
		await db.insert(profile_versions).values({
			slug: 'default',
			name: 'Default',
			profile_id: profile.id,
			date_created: new Date()
		});

		// Populate collected_data so AI features (suggestions, cover letters, …)
		// see the profile fields immediately. Without this they'd get `{}` until
		// the lazy backfill in createAndGenerateAiChat fires on first use.
		await exportProfile(profile.id);

		redirect(303, `/profile/start?profile=${profile.id}&created=true`);
	},

	/**
	 * Import profile from JSON export
	 */
	import: async ({ request, locals }) =>
		withImportTurn(locals.user?.id, async () => {
			const user = locals.user;
			if (!user) {
				return fail(401, { error: 'Not authenticated' });
			}

			const formData = await request.formData();
			const file = formData.get('file') as File | null;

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

				const refused = await profileQuotaFailure(user.id);
				if (refused) return refused;

				let result: { profileId: number; profileName: string };
				try {
					result = await withinProfileLimit(user.id, () => importProfileFromJson(data, user.id));
				} catch (e) {
					if (isHttpError(e)) return fail(e.status, { error: e.body.message });
					const message = e instanceof Error ? e.message : 'Import failed';
					return fail(500, { error: message });
				}

				redirect(303, `/profile/start?profile=${result.profileId}&created=true`);
			} finally {
				release();
			}
		})
};
