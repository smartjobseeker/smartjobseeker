/**
 * Export a profile's presentation templates (`presentation_templates`).
 *
 * A template is config plus a handful of images, one row each in
 * `presentation_template_assets`. The files that travel are the ones those rows
 * name, never an id that only stands in the config: an imported config can hold
 * the id of anybody's file, and the archive would hand it over.
 *
 * The config itself is exported with the ids in it, and the importer rewrites
 * them once the assets have new ids. That keeps a template with no assets a
 * byte-exact round trip.
 *
 * Those ids no longer *live* in the config — they are rows in
 * `presentation_template_assets` since 2026-08-31 — but they are folded back into it
 * on the way out, deliberately. The archive format is the one thing here that
 * outlives the schema: an export written last year still has to import, so
 * moving the ids in the database is not a reason to move them in the file.
 * `getResumeTemplatesForProfile` does the folding, which is also why this reads
 * through it rather than querying the table.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { dbDirect } from '#lib/server/db/index.ts';
import { and, asc, eq, inArray } from 'drizzle-orm';
import {
	files,
	media_items,
	media_renditions,
	presentation_templates
} from '#lib/server/db/schema.ts';
import { getFile } from '#lib/server/files.ts';
import { ensureRendered } from '#lib/server/media/renditions.ts';
import { OUTPUT_EXTENSIONS } from '#lib/media-library.ts';
import { foldAssetsIntoConfig } from '#lib/server/profile/presentation-templates.ts';
import {
	documentSections,
	withSections,
	type ResumeTemplateConfig
} from '#lib/resume-templates.ts';
import type { ExportedResumeTemplate, ExportedTemplateAsset, TemplateAssetPayload } from './types';

export async function buildTemplateExport(
	profileId: number,
	includeAssets: boolean
): Promise<{ templates: ExportedResumeTemplate[]; assetPayloads: TemplateAssetPayload[] }> {
	// Every template, not only the published ones — a draft is still the
	// author's work — so this cannot use `getResumeTemplatesForProfile`, which
	// filters by status. It borrows that function's fold instead.
	const rows = await dbDirect.query.presentation_templates.findMany({
		where: eq(presentation_templates.profile_id, profileId),
		orderBy: [asc(presentation_templates.sort), asc(presentation_templates.id)],
		with: {
			presentation_template_assets: { columns: { key: true, file_id: true, rendition_id: true } }
		}
	});

	const templates: ExportedResumeTemplate[] = [];
	const assetPayloads: TemplateAssetPayload[] = [];

	for (const [index, row] of rows.entries()) {
		const assets: ExportedTemplateAsset[] = [];
		const folded = foldAssetsIntoConfig(
			(row.config ?? {}) as ResumeTemplateConfig,
			row.presentation_template_assets
		);
		// A document template always says what it prints in the archive, with the
		// defaults it leans on written in: an importer reads a config without
		// `sections` as one made before templates could choose (withSections).
		const config =
			row.kind === 'document'
				? (withSections(folded, documentSections({ config: folded })) as ResumeTemplateConfig)
				: folded;

		if (includeAssets) {
			const slots = row.presentation_template_assets;
			const fileIds = slots.flatMap((slot) => slot.file_id ?? []);

			const known = fileIds.length
				? await dbDirect.query.files.findMany({
						where: inArray(files.id, fileIds),
						columns: { id: true, filename_download: true }
					})
				: [];

			for (const file of known) {
				try {
					const buffer = await getFile(file.id);
					const filename = file.filename_download || `${file.id}`;
					const archivePath = `templates/${String(index + 1).padStart(2, '0')}-${row.slug || 'template'}/${filename}`;

					assets.push({ file_id: file.id, archivePath, filename });
					assetPayloads.push({ archivePath, buffer });
				} catch (error) {
					console.warn(`[Export] Could not read template asset ${file.id}:`, error);
				}
			}

			// A slot showing a media library rendition (a portfolio theme's images
			// since 2026-11) travels as its picture, marked, so an archive that also
			// carries the library can restore it as a rendition again.
			const renditionIds = slots.flatMap((slot) => slot.rendition_id ?? []);
			const renditions = renditionIds.length
				? await dbDirect
						.select({ id: media_renditions.id })
						.from(media_renditions)
						.innerJoin(media_items, eq(media_items.id, media_renditions.item_id))
						.where(
							and(inArray(media_renditions.id, renditionIds), eq(media_items.profile_id, profileId))
						)
				: [];
			for (const { id } of renditions) {
				try {
					const drawn = await ensureRendered(id);
					if (!drawn) continue;
					const buffer = await readFile(
						join(process.cwd(), 'uploads', 'files', drawn.filenameDisk)
					);
					const filename = `${id}${OUTPUT_EXTENSIONS[drawn.format]}`;
					const archivePath = `templates/${String(index + 1).padStart(2, '0')}-${row.slug || 'template'}/${filename}`;
					assets.push({ file_id: id, archivePath, filename, rendition: true });
					assetPayloads.push({ archivePath, buffer });
				} catch (error) {
					console.warn(`[Export] Could not read template rendition ${id}:`, error);
				}
			}
		}

		templates.push({
			name: row.name || undefined,
			slug: row.slug || undefined,
			kind: row.kind || undefined,
			status: row.status || undefined,
			sort: row.sort,
			config,
			assets
		});
	}

	return { templates, assetPayloads };
}
