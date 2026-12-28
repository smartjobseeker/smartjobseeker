/**
 * Restore a profile's presentation templates, of both kinds.
 *
 * Assets are re-uploaded, which mints new file ids, so the config's references
 * have to be rewritten. The rewrite is a string substitution over the
 * serialised config: file ids are UUIDs, unique enough that swapping them
 * wherever they appear is safe and does not depend on knowing which keys hold
 * them.
 *
 * A template whose assets are missing from the archive still imports — it keeps
 * its original ids and renders without those images, which beats losing the
 * layout, fonts and colours too.
 *
 * An archive is whatever its sender made it, so two things are checked here.
 * An asset is stored only when its bytes are a picture, under a name this file
 * gives it: `/assets/[id]` serves template assets to anyone, and the archive's
 * own name used to decide the type they were served as. And an asset row is
 * written only for a file this import stored. A config can name any uuid, and
 * a row for a file that was already there would have made someone else's
 * upload a public asset of this template, and a part of its next export.
 *
 * The rewritten ids are then lifted out of the config into
 * `presentation_template_assets`, where they live now. This happens on import
 * rather than in the archive format because an archive written before that table
 * existed has to import into it too: the file still carries the ids in the
 * config, and this is the one place that turns them into rows. Whatever is not
 * recognised as an asset stays in the config untouched.
 */

import { dbDirect, inDirectTransaction } from '#lib/server/db/index.ts';
import { eq, inArray } from 'drizzle-orm';
import {
	media_renditions,
	presentation_template_assets,
	presentation_templates
} from '#lib/server/db/schema.ts';
import { uploadFile } from '#lib/server/files.ts';
import { rasterFormat, stripImageMetadata } from '#lib/server/uploads/public-image.ts';
import { FORMAT_EXTENSIONS, FORMAT_MIME_TYPES } from '#lib/server/media/originals.ts';
import type { ExportedResumeTemplate } from './types';
import { templateKey } from './import-media-library';
import {
	LEGACY_TEMPLATE_SECTIONS,
	withSections,
	type ResumeTemplateConfig
} from '#lib/resume-templates.ts';
import { DEFAULT_TEMPLATE_KIND, isTemplateKind } from '#lib/presentation-templates.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A config is colours, fonts and choices: a few kB. The budget does not count it. */
const MAX_CONFIG_CHARS = 500_000;

/** Unambiguous key for the (kind, slug) uniqueness the table enforces. */
const slugKey = (kind: string, slug: string) => JSON.stringify([kind, slug]);

/**
 * The asset slots a config names, as `{ key, fileId }`, and the config without
 * them.
 *
 * Only the two shapes the format has ever used are read: `config.assets.*` and
 * the top-level `thumbnail`. A value this does not recognise is left in the
 * config, where it does no harm: an export takes files from the asset rows only.
 */
export function splitConfigAssets(config: unknown): {
	config: unknown;
	assets: { key: string; fileId: string }[];
} {
	if (!config || typeof config !== 'object' || Array.isArray(config)) return { config, assets: [] };

	const rest = { ...(config as ResumeTemplateConfig) };
	const assets: { key: string; fileId: string }[] = [];

	if (typeof rest.thumbnail === 'string' && UUID_RE.test(rest.thumbnail)) {
		assets.push({ key: 'thumbnail', fileId: rest.thumbnail });
		delete rest.thumbnail;
	}

	if (rest.assets && typeof rest.assets === 'object' && !Array.isArray(rest.assets)) {
		const remaining: Record<string, string> = {};
		for (const [key, value] of Object.entries(rest.assets as Record<string, unknown>)) {
			if (typeof value === 'string' && UUID_RE.test(value) && key !== 'thumbnail') {
				assets.push({ key, fileId: value });
			} else if (typeof value === 'string') {
				remaining[key] = value;
			}
		}
		if (Object.keys(remaining).length > 0) rest.assets = remaining;
		else delete rest.assets;
	}

	return { config: rest, assets };
}

/** Replace each old file id with its new one throughout the config. */
export function rewriteConfigFileIds(config: unknown, idMap: Map<string, string>): unknown {
	if (idMap.size === 0 || config === null || config === undefined) return config;

	let serialised = JSON.stringify(config);
	for (const [oldId, newId] of idMap) {
		serialised = serialised.split(oldId).join(newId);
	}
	return JSON.parse(serialised);
}

export async function importResumeTemplates(
	profileId: number,
	templates: ExportedResumeTemplate[],
	assetBuffers: Map<string, Buffer>,
	/**
	 * Source rendition id -> restored rendition id, when the archive carried the
	 * media library: a theme slot that showed a rendition shows one again.
	 */
	renditionIds: Map<string, string> = new Map(),
	/**
	 * Every rendition the archive's library lists, restored or not. The archive's
	 * own copy of one is never stored in its place: it was not counted against the
	 * storage budget (`parseExportZip`).
	 */
	listedRenditions: ReadonlySet<string> = new Set()
): Promise<{
	imported: number;
	assetsRestored: number;
	/** `templateKey(kind, slug as exported)` -> the template made for it. */
	templateIds: Map<string, number>;
}> {
	const now = new Date();
	let imported = 0;
	let assetsRestored = 0;
	const templateIds = new Map<string, number>();
	// The new ids that name renditions rather than files, for the asset rows below.
	const restoredRenditions = new Set<string>();

	// (kind, slug) is unique per profile since migration 0044, and this import
	// is not always preceded by a delete: only an overwrite clears the existing
	// templates first, so a merge lands next to whatever is already there. Two
	// rows wanting one slug used to be allowed and merely ambiguous — the slug
	// lookup is a `findFirst` — and would now abort the whole import on a
	// constraint violation. Rather than refuse, take the next free slug, which
	// is what the rest of this file does with every other missing or unusable
	// field.
	const taken = new Set(
		(
			await dbDirect.query.presentation_templates.findMany({
				where: eq(presentation_templates.profile_id, profileId),
				columns: { kind: true, slug: true }
			})
		).map((r) => slugKey(r.kind, r.slug))
	);

	function claimSlug(kind: string, wanted: string): string {
		let slug = wanted;
		for (let n = 2; taken.has(slugKey(kind, slug)); n++) slug = `${wanted}-${n}`;
		taken.add(slugKey(kind, slug));
		return slug;
	}

	for (const template of templates) {
		if ((JSON.stringify(template.config)?.length ?? 0) > MAX_CONFIG_CHARS) {
			console.warn('[Import] Template skipped, its config is too large');
			continue;
		}
		const idMap = new Map<string, string>();
		// The files this template's assets were stored as, just now.
		const stored = new Set<string>();

		for (const asset of template.assets ?? []) {
			// The id is what the config is searched for, so it has to be one: a short
			// text that stands in it a million times would each become a uuid (SEC-008).
			if (!UUID_RE.test(asset.file_id)) continue;
			const rendition = asset.rendition ? renditionIds.get(asset.file_id) : undefined;
			if (rendition) {
				idMap.set(asset.file_id, rendition);
				restoredRenditions.add(rendition);
				assetsRestored++;
				continue;
			}
			if (asset.rendition && listedRenditions.has(asset.file_id)) continue;
			const buffer = assetBuffers.get(asset.archivePath);
			if (!buffer) {
				console.warn(`[Import] Template asset missing from archive: ${asset.archivePath}`);
				continue;
			}

			const format = rasterFormat(buffer);
			if (!format) {
				console.warn(`[Import] Template asset is not a picture, skipped: ${asset.archivePath}`);
				continue;
			}

			try {
				// The name keeps the archive's stem for the admin file browser and
				// takes its extension from the bytes, as the stored type does.
				const stem =
					String(asset.filename ?? '')
						.split(/[\\/]/)
						.pop()
						?.replace(/\.[^.]*$/, '')
						.replace(/[^\w .-]+/g, '')
						.trim()
						.slice(0, 100) || 'asset';
				const filename = `${stem}${FORMAT_EXTENSIONS[format]}`;
				const upload = {
					// Template artwork is served publicly from `/assets/[id]`, so an
					// image loses its EXIF on the way in (see public-image.ts).
					buffer: await stripImageMetadata(buffer),
					filename,
					title: filename,
					mimeType: FORMAT_MIME_TYPES[format]
				};
				// A savepoint, or a row that fails here takes the whole import along.
				const uploaded = await inDirectTransaction(() => uploadFile(upload));
				idMap.set(asset.file_id, uploaded.id);
				stored.add(uploaded.id);
				assetsRestored++;
			} catch (error) {
				console.warn(`[Import] Could not restore template asset ${asset.filename}:`, error);
			}
		}

		// name and slug are NOT NULL; fall back rather than refuse the import.
		const name = template.name?.trim() || 'Imported template';
		const wantedSlug =
			template.slug?.trim() ||
			name
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, '-')
				.replace(/(^-|-$)/g, '') ||
			'imported-template';

		const { config: split, assets } = splitConfigAssets(
			rewriteConfigFileIds(template.config, idMap)
		);

		// An archive written before the kinds split carries no `kind`, and
		// everything in one is a CV template — which is what the column
		// defaults to. An unrecognised value is treated the same way rather
		// than stored: the unique key is (profile, kind, slug), so a typo here
		// would quietly create a template nothing can ever look up.
		const declaredKind = template.kind ?? '';
		const kind = isTemplateKind(declaredKind) ? declaredKind : DEFAULT_TEMPLATE_KIND;
		const slug = claimSlug(kind, wantedSlug);
		// A document template exported without `sections` was made before a
		// template could choose, when the renderer had no projects section, and
		// it comes back printing what it printed then. Since templates could
		// choose, every export writes them in (export-templates.ts).
		const config = kind === 'document' ? withSections(split, LEGACY_TEMPLATE_SECTIONS) : split;

		const [row] = await dbDirect
			.insert(presentation_templates)
			.values({
				profile_id: profileId,
				name,
				slug,
				kind,
				status: template.status || 'draft',
				sort: template.sort ?? null,
				config,
				date_created: now,
				date_updated: now
			})
			.returning({ id: presentation_templates.id });
		if (template.slug) templateIds.set(templateKey(kind, template.slug), row.id);

		// Only a file this import stored for this template becomes a row. An id
		// the archive named but never restored (a missing asset, or an export
		// from an instance whose file store had already lost it) is dropped,
		// which is what a broken reference was already worth. So is an id that
		// happens to be a file here already: that file is someone's upload, and
		// a row would publish it.
		if (assets.length > 0) {
			const known = stored;
			const renditionAssets = assets.filter((a) => restoredRenditions.has(a.fileId));
			const knownRenditions = new Set(
				renditionAssets.length
					? (
							await dbDirect.query.media_renditions.findMany({
								where: inArray(
									media_renditions.id,
									renditionAssets.map((a) => a.fileId)
								),
								columns: { id: true }
							})
						).map((r) => r.id)
					: []
			);
			const rows = assets
				.filter((a) => known.has(a.fileId) || knownRenditions.has(a.fileId))
				.map((a) => ({
					template_id: row.id,
					key: a.key,
					file_id: knownRenditions.has(a.fileId) ? null : a.fileId,
					rendition_id: knownRenditions.has(a.fileId) ? a.fileId : null,
					date_created: now
				}));
			if (rows.length > 0) {
				await dbDirect.insert(presentation_template_assets).values(rows).onConflictDoNothing();
			}
		}

		imported++;
	}

	return { imported, assetsRestored, templateIds };
}

/** Every presentation template the profile owns, of both kinds. */
export async function deleteProfilePresentationTemplates(profileId: number): Promise<void> {
	await dbDirect
		.delete(presentation_templates)
		.where(eq(presentation_templates.profile_id, profileId));
}
