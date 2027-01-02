/**
 * A second profile that starts as a copy of one the account has, to aim at
 * another kind of role.
 *
 * It is an export and an import in one go, like the demo's clone
 * (demo/provision.ts), and differs from that in what it takes along:
 *
 * - With its pictures, documents and certificate files, each stored again. A
 *   file both profiles pointed at would go with the first one deleted. They
 *   count against the plan, as an import's do.
 * - Without applications, job matches and blog posts, which are about the
 *   profile they were made for and would be there twice.
 * - Search tasks come switched off: two profiles running the same searches
 *   would spend twice the credits before anything was changed in the copy.
 * - The email digest stays off, and nothing is published: both are choices to
 *   make once the copy is its own profile.
 */
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	certificates,
	files,
	profile_versions,
	profiles,
	search_tasks
} from '#lib/server/db/schema.ts';
import { copyStoriesAndCheatSheets } from '#lib/server/demo/copy-applications.ts';
import { entityMap } from '#lib/server/export/entity-map.ts';
import {
	buildProfileExport,
	buildSettingsExport,
	importExportData,
	importSettings,
	type SettingsExportData
} from '#lib/server/export/index.ts';
import { getFile } from '#lib/server/files.ts';
import {
	withinTextBudget,
	withinWriteBudget,
	WRITE_BUDGET_MESSAGE
} from '#lib/server/middleware/write-budget.ts';
import {
	attachCertificateFile,
	certificateFilesByName,
	matchFilesByName
} from '#lib/server/profile/certificate-file.ts';
import { withinProfileLimit } from '#lib/server/profile/quota.ts';

/** Room for the suffix, and for the number a second copy gets, in `profiles.name`. */
const MAX_NAME_CHARS = 240;

export function copyName(name: string | null | undefined): string {
	return `${(name?.trim() || 'Unnamed Profile').slice(0, MAX_NAME_CHARS)} (copy)`;
}

type BuiltExport = Awaited<ReturnType<typeof buildProfileExport>>;

/**
 * The export's files as the import takes them, and what they come to once
 * stored. The import draws the library's renditions again from the originals,
 * and shows a template's picture from the library when it is there, so neither
 * is counted: the same sum `parseExportZip` makes of an archive.
 */
function filesToImport({ data, documentFiles, templateAssets, libraryFiles }: BuiltExport) {
	const originals = new Set((data.media_library?.items ?? []).map((item) => item.archivePath));
	const renditions = new Set((data.media_library?.renditions ?? []).map((r) => r.id));
	const inLibrary = new Set(
		(data.resume_templates ?? [])
			.flatMap((template) => template.assets ?? [])
			.filter((asset) => asset.rendition && renditions.has(asset.file_id))
			.map((asset) => asset.archivePath)
	);
	const library = libraryFiles.filter((file) => originals.has(file.archivePath));
	const assets = templateAssets.filter((asset) => !inLibrary.has(asset.archivePath));
	return {
		documentTexts: new Map(documentFiles.map((file) => [file.archivePath, file.text])),
		libraryFiles: new Map(library.map((file) => [file.archivePath, file.buffer])),
		templateAssets: new Map(assets.map((asset) => [asset.archivePath, asset.buffer])),
		storedBytes: [...library, ...assets].reduce((sum, file) => sum + file.buffer.length, 0)
	};
}

/** What the stories and cheat sheets take, earlier versions included: they are copied as rows. */
async function prepKb(profileId: number): Promise<number> {
	const [row] = await db
		.select({
			bytes: sql<string>`(
				(SELECT coalesce(sum(octet_length(s::text)), 0) FROM project_stories s
					WHERE s.profile_id = ${profileId})
				+ (SELECT coalesce(sum(octet_length(v::text)), 0) FROM story_versions v
					JOIN project_stories s ON s.id = v.story WHERE s.profile_id = ${profileId})
				+ (SELECT coalesce(sum(octet_length(c::text)), 0) FROM cheat_sheets c
					WHERE c.profile_id = ${profileId})
				+ (SELECT coalesce(sum(octet_length(v::text)), 0) FROM cheat_sheet_versions v
					JOIN cheat_sheets c ON c.id = v.cheat_sheet WHERE c.profile_id = ${profileId})
			)`
		})
		.from(profiles)
		.where(eq(profiles.id, profileId));
	return Math.ceil(Number(row?.bytes ?? 0) / 1024);
}

/** The certificates' own files, which no export carries. Matched by name, as an import does. */
async function copyCertificateFiles(sourceId: number, targetId: number): Promise<void> {
	const byName = await certificateFilesByName(sourceId);
	if (byName.size === 0) return;
	const rows = await db
		.select({ id: certificates.id, name: certificates.name })
		.from(certificates)
		.where(eq(certificates.profile_id, targetId))
		.orderBy(certificates.sort, certificates.id);
	for (const { id, fileId } of matchFilesByName(rows, byName).assignments) {
		const [file] = await db
			.select({ name: files.filename_download })
			.from(files)
			.where(eq(files.id, fileId));
		await attachCertificateFile(targetId, id, {
			filename: file?.name || 'certificate',
			bytes: await getFile(fileId)
		});
	}
}

/** Which versions a tailored resume and CV start from, found by slug: the import keeps those. */
async function copyBaseVersions(sourceId: number, targetId: number): Promise<void> {
	const source = await db.query.profiles.findFirst({
		where: eq(profiles.id, sourceId),
		columns: { base_cv_version_id: true, base_resume_version_id: true }
	});
	if (!source?.base_cv_version_id && !source?.base_resume_version_id) return;

	const libraryOf = (profileId: number) =>
		db
			.select({ id: profile_versions.id, slug: profile_versions.slug })
			.from(profile_versions)
			.where(
				and(
					eq(profile_versions.profile_id, profileId),
					isNull(profile_versions.application_id),
					isNotNull(profile_versions.slug)
				)
			);
	const slugs = new Map((await libraryOf(sourceId)).map((v) => [v.id, v.slug]));
	const copies = new Map((await libraryOf(targetId)).map((v) => [v.slug, v.id]));
	const copyOf = (id: number | null) =>
		(id === null ? null : copies.get(slugs.get(id) ?? '')) ?? null;
	await db
		.update(profiles)
		.set({
			base_cv_version_id: copyOf(source.base_cv_version_id),
			base_resume_version_id: copyOf(source.base_resume_version_id)
		})
		.where(eq(profiles.id, targetId));
}

async function copySettings(
	settings: SettingsExportData,
	targetId: number,
	userId: string
): Promise<void> {
	await importSettings(
		targetId,
		userId,
		{
			...settings,
			search_tasks: settings.search_tasks?.map((task) => ({ ...task, is_active: false }))
		},
		{
			replaceExistingTasks: false,
			applyMatchConfig: true,
			applyEmailDigest: false,
			applySalary: true,
			applyDirectives: true,
			// The account has these tasks already, on sites it was let onto.
			anySite: true
		}
	);
	// Off as if by hand, so nothing but the owner turns one on (update-task.ts).
	await db
		.update(search_tasks)
		.set({ user_paused_at: new Date() })
		.where(eq(search_tasks.profile_id, targetId));
}

/**
 * Copy a profile within its own account, all of it or nothing, and return the
 * new one's id. Ownership is the caller's to check. Throws SvelteKit's 403 when
 * the plan has no room for another profile, or for its files, and a 429 when
 * the account has written too much in a short time.
 */
export function duplicateProfile(sourceId: number, userId: string): Promise<number> {
	return withinProfileLimit(userId, async () => {
		const built = await buildProfileExport(sourceId, {
			includeMedia: true,
			includeDocuments: true
		});
		const archive = filesToImport(built);
		const settings = await buildSettingsExport(sourceId);
		// The request is a few bytes and what it writes is a whole profile, so the
		// text counts as an import's does (SEC-107).
		if (
			!(await withinTextBudget(userId, { profile: built.data, settings }, archive.documentTexts)) ||
			!(await withinWriteBudget(userId, await prepKb(sourceId)))
		) {
			error(429, WRITE_BUDGET_MESSAGE);
		}
		const { profileId, createdIds } = await importExportData(
			{
				...built.data,
				profile: { ...built.data.profile, name: copyName(built.data.profile.name) }
			},
			userId,
			archive
		);
		await copyCertificateFiles(sourceId, profileId);
		await copyBaseVersions(sourceId, profileId);
		await copyStoriesAndCheatSheets(
			sourceId,
			profileId,
			entityMap(built.entityPositions, createdIds)
		);
		await copySettings(settings, profileId, userId);
		return profileId;
	});
}
