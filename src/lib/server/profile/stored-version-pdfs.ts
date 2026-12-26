/**
 * The PDFs already stored for a version, when a change reaches all of them.
 *
 * A version is exported per template and language, and the PDF routes serve the
 * stored file. So a version made anonymous leaves files behind that still name
 * the applicant, one link away. Those are taken down before anything is
 * rendered: a render that fails then leaves no file, not one with their name.
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { dbDirect as db, inDirectTransaction } from '#lib/server/db/index.ts';
import { files, profile_exports } from '#lib/server/db/schema.ts';
import { holdVersions, versionAnonymity } from '#lib/server/profile/anonymity.ts';
import { legacyExportFormat } from '#lib/server/profile/export-files.ts';
import { generateVersionPdfs } from '#lib/server/profile/generate-version-pdfs.ts';
import { reapFileRefs, type ReapResult } from '#lib/server/uploads/reap.ts';

/** One pair of documents (resume and CV) a version was exported as. */
export interface StoredPdfs {
	slug: string;
	template: string | null;
	locale: string | null;
}

/** Every `export_format` a version's PDFs are served under, to its slug. */
function formatsOf(slugs: string[]): Map<string, string> {
	return new Map(
		slugs.flatMap((slug) => [
			[slug, slug],
			[legacyExportFormat(slug, 'Resume'), slug],
			[legacyExportFormat(slug, 'CV'), slug]
		])
	);
}

const pdfsOf = (profileId: number, formats: Map<string, string>) =>
	and(
		eq(profile_exports.profile_id, profileId),
		eq(profile_exports.file_type, 'pdf'),
		inArray(profile_exports.export_type, ['resume', 'cv']),
		inArray(profile_exports.export_format, [...formats.keys()])
	);

/** Which templates and languages these versions have stored PDFs in. */
export async function storedPdfs(profileId: number, slugs: string[]): Promise<StoredPdfs[]> {
	if (slugs.length === 0) return [];
	const formats = formatsOf(slugs);
	const rows = await db
		.selectDistinct({
			format: profile_exports.export_format,
			template: profile_exports.template,
			locale: profile_exports.locale
		})
		.from(profile_exports)
		.where(pdfsOf(profileId, formats));

	const found = new Map<string, StoredPdfs>();
	for (const { format, template, locale } of rows) {
		const slug = formats.get(format ?? '');
		if (slug) found.set(JSON.stringify([slug, template, locale]), { slug, template, locale });
	}
	return [...found.values()];
}

/**
 * Take down every stored PDF of these versions, older ones included: the
 * routes serve the newest that is left. They stop being served with the one
 * delete of their rows; the files follow, and one that cannot be removed is
 * logged and left to the orphaned-file sweep. Called in the transaction that
 * makes them anonymous, so that neither happens without the other.
 */
export async function removeStoredPdfs(profileId: number, slugs: string[]): Promise<void> {
	if (slugs.length === 0) return;
	const removed = await db
		.delete(profile_exports)
		.where(pdfsOf(profileId, formatsOf(slugs)))
		.returning({ fileId: profile_exports.file_id });
	if (removed.length === 0) return;
	try {
		// Its own savepoint: in a caller's transaction, a failure here must not
		// undo the removal.
		const { failures } = await inDirectTransaction(() =>
			reapFileRefs({ fileIds: removed.map(({ fileId }) => fileId), mediaPaths: [] })
		);
		if (failures.length > 0) console.error('[stored-version-pdfs] Files left behind:', failures);
	} catch (err) {
		console.error('[stored-version-pdfs] Files left behind:', err);
	}
}

/**
 * Render these again, one at a time. One that fails is logged and the rest
 * still get their turn. True when none failed.
 */
export async function printAgain(profileId: number, pdfs: StoredPdfs[]): Promise<boolean> {
	let allMade = true;
	for (const { slug, template, locale } of pdfs) {
		try {
			await generateVersionPdfs(profileId, slug, template, locale);
		} catch (err) {
			allMade = false;
			console.error('[stored-version-pdfs] PDF render failed for', slug, template, locale, err);
		}
	}
	return allMade;
}

/** A stored PDF of an anonymous version, made while the version still named its owner. */
export interface NamedPdf {
	exportId: number;
	fileId: string;
	slug: string;
	exportType: string;
	template: string | null;
	locale: string | null;
	/** The file the version's PDF link answers with, not an older one behind it. */
	served: boolean;
}

/**
 * The PDFs that name the owner of what is an anonymous version by now: those
 * stored before making a version anonymous took them down.
 *
 * Told by the file name. A render puts the owner's name before "Resume" or
 * "CV", and leaves it out for an anonymous version. Whatever comes first is
 * enough, since the owner can have changed their name since.
 */
export async function namedPdfs(profileId: number): Promise<NamedPdf[]> {
	const slugs = [...(await versionAnonymity(profileId)).values()].flatMap(({ slug, anonymous }) =>
		anonymous && slug ? [slug] : []
	);
	if (slugs.length === 0) return [];
	const formats = formatsOf(slugs);
	const rows = await db
		.select({
			exportId: profile_exports.id,
			fileId: profile_exports.file_id,
			exportType: profile_exports.export_type,
			format: profile_exports.export_format,
			template: profile_exports.template,
			locale: profile_exports.locale,
			status: profile_exports.status,
			filename: files.filename_download
		})
		.from(profile_exports)
		.innerJoin(files, eq(files.id, profile_exports.file_id))
		.where(pdfsOf(profileId, formats))
		.orderBy(desc(profile_exports.date_updated));

	// As the PDF routes choose: the newest published one under the slug, and
	// only without any, the newest under the older name.
	const served = new Map<string, { exportId: number; current: boolean }>();
	const linkOf = (row: (typeof rows)[number]) =>
		JSON.stringify([formats.get(row.format ?? ''), row.exportType, row.template, row.locale]);
	for (const row of rows) {
		if (row.status !== 'published') continue;
		const current = slugs.includes(row.format ?? '');
		const chosen = served.get(linkOf(row));
		if (!chosen || (current && !chosen.current)) {
			served.set(linkOf(row), { exportId: row.exportId, current });
		}
	}

	return rows.flatMap((row) => {
		const slug = formats.get(row.format ?? '');
		const label = row.exportType === 'cv' ? 'CV' : 'Resume';
		if (!slug || row.filename.startsWith(`${label} - `)) return [];
		const { exportId, fileId, exportType, template, locale } = row;
		const isServed = served.get(linkOf(row))?.exportId === exportId;
		return [{ exportId, fileId, slug, exportType, template, locale, served: isServed }];
	});
}

/**
 * Take those down, and say which they were. All of a profile's or none: unlike
 * removeStoredPdfs, a failure is the caller's to see, who can run it again.
 * A file something else still points at, such as the CV sent with an
 * application, stays (`filesRetained`).
 */
export async function removeNamedPdfs(
	profileId: number
): Promise<{ pdfs: NamedPdf[]; files: ReapResult | null }> {
	return inDirectTransaction(async () => {
		// Looked up in here: a version can stop being anonymous in between.
		await holdVersions(profileId, 'update');
		const pdfs = await namedPdfs(profileId);
		if (pdfs.length === 0) return { pdfs, files: null };
		await db.delete(profile_exports).where(
			inArray(
				profile_exports.id,
				pdfs.map(({ exportId }) => exportId)
			)
		);
		const reaped = await reapFileRefs({
			fileIds: [...new Set(pdfs.map(({ fileId }) => fileId))],
			mediaPaths: []
		});
		return { pdfs, files: reaped };
	});
}
