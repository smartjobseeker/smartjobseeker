/**
 * Import export data (v2.0 format)
 */

import { eq, and } from 'drizzle-orm';
import { dbDirect, inDirectTransaction } from '#lib/server/db/index.ts';
import { newProfileSlug } from '#lib/server/utils/slug-generator.ts';
import { profiles, profile_field_variant_templates } from '#lib/server/db/schema.ts';
import { documentTextBytes, importDocuments } from './import-documents';
import { importTranslations, type CreatedTranslationIds } from './import-translations';
import { importResumeTemplates } from './import-templates';
import {
	deleteProfileMediaLibrary,
	emptyMediaLibraryIdMaps,
	importMediaLibrary,
	requireImportableLibrary,
	restoreItemTemplates,
	templateKey,
	restoreProjectGalleries,
	restoreSlotRenditions,
	type MediaLibraryIdMaps
} from './import-media-library';
import type { ExportData, FullExportData } from './types';
import {
	certificateFilesByName,
	restoreCertificateFiles
} from '#lib/server/profile/certificate-file.ts';
import {
	deleteProfileChildren,
	getUniqueProfileName,
	buildProfileUpdateData,
	whatArchiveBrings
} from './import-data/profile';
import { importProfileEntities, slotSources, gallerySources } from './import-data/profile-entities';
import { importFullAccountEntities } from './import-data/account-entities';
import { readKeptWork, relinkKeptWork, type KeptWork } from './import-data/kept-work';
import { holdVersions } from '#lib/server/profile/anonymity.ts';
import { requireStorageQuota } from '#lib/server/billing/require-storage-quota.ts';
import { requireDocumentQuota } from '#lib/server/billing/require-document-quota.ts';
import { lockStorageBudget } from '#lib/server/uploads/storage-room.ts';
import { requireImportableVersions } from '#lib/server/profile/imported-versions.ts';
import { removeNamedPdfs } from '#lib/server/profile/stored-version-pdfs.ts';

interface ImportOptions {
	overwriteProfileId?: number;
	/** Extracted document text from the archive, keyed by archive path. Without
	 *  it, documents in the manifest are skipped rather than imported empty. */
	documentTexts?: Map<string, string>;
	/** CV template asset bytes from the archive, keyed by archive path. */
	templateAssets?: Map<string, Buffer>;
	/** The media library's originals and renditions from the archive, keyed by archive path. */
	libraryFiles?: Map<string, Buffer>;
	/** What is attached to a full account's applications, keyed by archive path. */
	applicationFiles?: Map<string, Buffer>;
	/**
	 * What the archive's files take once stored (`parseExportZip`'s
	 * `storedBytes`). Given, the import is held to the account's plan, its
	 * documents too, and SvelteKit's 403 undoes it when it does not fit. Left
	 * out by what spends nobody's plan: the demo's copies and the seeds.
	 */
	storedBytes?: number;
}

interface ImportResult {
	profileId: number;
	profileName: string;
	mediaPathMapping: Map<string, string>;
	/** Slots this import filled from the archive's media library (`slotKey`). */
	librarySlots: Set<string>;
	documentsImported: number;
	translationsImported: number;
	templatesImported: number;
	applicationsImported: number;
	/** Jobs not applied to that the payload carried (`jobs`). */
	jobsImported: number;
	/**
	 * The id each imported row was given, by its position in the payload. Read
	 * beside the export's `entityPositions` by a same-database copy
	 * (`entity-map.ts`).
	 */
	createdIds: CreatedTranslationIds;
}

/**
 * Import export data into the database, all of it or nothing: an overwrite
 * deletes first, and an import cut off after that left an emptied profile.
 */
export function importExportData(
	data: ExportData,
	userId: string,
	options: ImportOptions = {}
): Promise<ImportResult> {
	return inDirectTransaction(() => importInTransaction(data, userId, options));
}

async function importInTransaction(
	data: ExportData,
	userId: string,
	options: ImportOptions
): Promise<ImportResult> {
	const { overwriteProfileId, documentTexts, templateAssets, libraryFiles, applicationFiles } =
		options;
	// The library comes back only with its files: rows without originals are
	// nothing to restore.
	const library = data.media_library && libraryFiles ? data.media_library : null;
	const p = data.profile;
	requireImportableVersions(p.profile_versions);
	if (library) requireImportableLibrary(library);

	let profileId: number;
	let finalName: string;
	// Certificate files the overwrite would otherwise drop: the payload carries
	// none. See `certificateFilesByName`.
	let keptCertificateFiles: Map<string, string[]> | null = null;
	// What the overwrite leaves in place but names rows that it replaces.
	let keptWork: KeptWork | null = null;
	const brings = whatArchiveBrings(data, documentTexts !== undefined);

	// Track old path -> new path mapping for media files
	const mediaPathMapping = new Map<string, string>();

	if (overwriteProfileId) {
		// Overwrite existing profile - delete all child records first
		const existingProfile = await dbDirect.query.profiles.findFirst({
			where: and(eq(profiles.id, overwriteProfileId), eq(profiles.user_id, userId))
		});

		if (!existingProfile) {
			throw new Error('Profile not found or not owned by user');
		}

		// Before the first delete: a PDF being stored holds these rows too, and one
		// that got between the delete and the lock would wait on this import while
		// it waits on the PDF.
		await holdVersions(overwriteProfileId, 'update');

		// Clear the child records this payload is able to replace
		keptCertificateFiles = await certificateFilesByName(overwriteProfileId);
		keptWork = await readKeptWork(overwriteProfileId, brings);
		await deleteProfileChildren(overwriteProfileId, brings);
		// The library only when the archive brings one to put back.
		if (library) await deleteProfileMediaLibrary(overwriteProfileId);

		// Generate unique name (excluding self)
		const baseName = p.name || existingProfile.name || 'Imported Profile';
		finalName = await getUniqueProfileName(baseName, userId, overwriteProfileId);

		// Update the profile
		await dbDirect
			.update(profiles)
			// An overwrite replaces what every stored PDF printed.
			.set({ ...buildProfileUpdateData(p, finalName), printed_updated: new Date() })
			.where(eq(profiles.id, overwriteProfileId));

		profileId = overwriteProfileId;
	} else {
		// Create new profile
		const baseName = p.name || 'Imported Profile';
		finalName = await getUniqueProfileName(baseName, userId);

		// Generate unique slug
		const finalSlug = await newProfileSlug(finalName, userId);

		const [profile] = await dbDirect
			.insert(profiles)
			.values({
				user_id: userId,
				is_default: false,
				slug: finalSlug,
				...buildProfileUpdateData(p, finalName),
				date_created: new Date()
			})
			.returning();

		profileId = profile.id;
	}

	// Import profile-related entities
	const { projectIds, translationIds } = await importProfileEntities(
		profileId,
		p,
		mediaPathMapping
	);
	if (keptCertificateFiles) await restoreCertificateFiles(profileId, keptCertificateFiles);

	// Every file and document the archive brings, against the plan (SEC-020,
	// SEC-022). Only here is it known what an overwrite freed: a picture still
	// shown stayed, and the kept certificates have their files back. Before any
	// file is written, and with no other import or upload in between.
	if (options.storedBytes !== undefined) {
		await lockStorageBudget(dbDirect, userId);
		if (options.storedBytes > 0) await requireStorageQuota(userId, options.storedBytes);
		if (data.documents?.length && documentTexts) {
			const bytes = data.documents.reduce(
				(sum, document) => sum + documentTextBytes(document, documentTexts),
				0
			);
			await requireDocumentQuota(userId, bytes, data.documents.length);
		}
	}

	// The media library, and the slots that show its pictures. Before the
	// applications, whose records name renditions, and the templates, whose
	// theme slots may too.
	let mediaMaps: MediaLibraryIdMaps = emptyMediaLibraryIdMaps();
	let librarySlots = new Set<string>();
	if (library && libraryFiles) {
		mediaMaps = await importMediaLibrary(profileId, library, libraryFiles, {
			allOrNothing: overwriteProfileId !== undefined
		});
		librarySlots = await restoreSlotRenditions(
			mediaMaps,
			slotSources(p, profileId, translationIds)
		);
		await restoreProjectGalleries(mediaMaps, gallerySources(p, translationIds));
	}

	// Import full account data if scope is "full"
	let applicationsImported = 0;
	let jobsImported = 0;
	if (data.scope === 'full') {
		({ applicationsImported, jobsImported } = await importFullAccountEntities(
			profileId,
			userId,
			data as FullExportData,
			mediaMaps,
			{ profileId, created: translationIds, files: applicationFiles }
		));
	}

	// Uploaded documents. Their text lives in the archive, so a JSON-only import
	// has nothing to restore even when the manifest is present.
	let documentsImported = 0;
	if (data.documents?.length && documentTexts) {
		documentsImported = await importDocuments(profileId, data.documents, documentTexts, projectIds);
	}

	// Translation overlay — plain text, so it restores from a JSON import too.
	let translationsImported = 0;
	if (data.translations?.length) {
		translationsImported = await importTranslations(profileId, data.translations, translationIds);
	}

	// CV templates. Config restores either way; the images need the archive.
	let templatesImported = 0;
	if (data.resume_templates?.length) {
		const result = await importResumeTemplates(
			profileId,
			data.resume_templates,
			templateAssets ?? new Map(),
			mediaMaps.renditions,
			new Set((data.media_library?.renditions ?? []).map((r) => r.id))
		);
		templatesImported = result.imported;
		await restoreItemTemplates(mediaMaps, result.templateIds);

		// The wordings each document template uses by default. Both ends exist
		// only now: the wordings were made with the profile, the templates just
		// above, and each is named by where it sits in the payload.
		const defaults = (p.field_variants ?? []).flatMap((v, index) => {
			const variantId = translationIds.fieldVariantIdByIndex[index];
			if (variantId === undefined) return [];
			return (v?.default_in ?? []).flatMap((slug) => {
				const templateId = result.templateIds.get(templateKey('document', slug));
				return templateId === undefined
					? []
					: [{ variant_id: variantId, template_id: templateId, date_created: new Date() }];
			});
		});
		if (defaults.length > 0) {
			await dbDirect.insert(profile_field_variant_templates).values(defaults).onConflictDoNothing();
		}
	}

	// Last, when every row the archive brings is there to point at.
	if (keptWork) await relinkKeptWork(profileId, keptWork);
	// The stored PDFs stay with the profile, by slug: a version the archive has as
	// anonymous finds those of the one it replaced.
	if (overwriteProfileId) await removeNamedPdfs(profileId);

	return {
		profileId,
		profileName: finalName,
		mediaPathMapping,
		librarySlots,
		documentsImported,
		translationsImported,
		templatesImported,
		applicationsImported,
		jobsImported,
		createdIds: translationIds
	};
}

/**
 * Check if export data is valid
 */
export function validateExportData(data: unknown): data is ExportData {
	if (!data || typeof data !== 'object') return false;

	const d = data as Record<string, unknown>;

	// Check required fields
	if (d.version !== '2.0') return false;
	if (!['profile', 'full'].includes(d.scope as string)) return false;
	if (typeof d.exported_at !== 'string') return false;
	if (!d.profile || typeof d.profile !== 'object') return false;

	return true;
}

/**
 * Check if data is legacy v1.0 format
 */
export function isLegacyFormat(data: unknown): boolean {
	if (!data || typeof data !== 'object') return false;

	const d = data as Record<string, unknown>;

	// Legacy format has "profile" at root without version field
	return (
		d.profile !== undefined &&
		d.version === undefined &&
		typeof (d.profile as Record<string, unknown>).name === 'string'
	);
}
