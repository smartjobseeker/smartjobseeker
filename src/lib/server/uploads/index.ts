/**
 * Unlinking a file under `uploads/`.
 *
 * This file used to hold the upload path of profile photos, logos and
 * banners: a shrunk copy written to `uploads/<kind>/`, served to anyone by
 * `/uploads/<path>`. The media library replaced that in 2026-11 (see
 * `server/media/`), migration 0091 dropped the `*_path` columns, and from then
 * on the route served only pictures no row named, including those of profiles
 * since deleted, which no erasure could find. The route and the writers went
 * on 2026-12-06. What is left under those folders on an older instance is
 * listed and removed by `scripts/sweep-orphaned-files.ts`.
 */

import { stat, unlink } from 'fs/promises';
import path from 'path';

// Base uploads directory - relative to project root
const UPLOADS_DIR = 'uploads';

/**
 * Throw unless this process can see the uploads (`uploads/files`).
 *
 * `deleteUpload` takes a missing file for one already gone, which is right
 * for one file and silent for a process that has no uploads at all: every
 * delete there removes the row, keeps the bytes and reports success. The
 * worker ran like that until 2026-12-18, with no uploads mounted on dev or on
 * a server, and account erasure runs in the worker. So a job that deletes
 * files asks this first, and stops before it deletes any row.
 */
export async function requireUploadsReachable(): Promise<void> {
	const dir = path.join(UPLOADS_DIR, 'files');
	const found = await stat(dir).catch(() => null);
	if (!found?.isDirectory()) {
		throw new Error(
			`${dir} is not there from ${process.cwd()}: refusing to delete rows whose files would stay on disk`
		);
	}
}

/**
 * Delete a file from uploads
 */
export async function deleteUpload(relativePath: string): Promise<void> {
	if (!relativePath) return;

	const fullPath = path.join(UPLOADS_DIR, relativePath);

	// Security: ensure path is within uploads directory
	const resolvedPath = path.resolve(fullPath);
	const uploadsPath = path.resolve(UPLOADS_DIR);
	if (resolvedPath !== uploadsPath && !resolvedPath.startsWith(uploadsPath + path.sep)) {
		throw new Error('Invalid file path');
	}

	try {
		await unlink(fullPath);
	} catch (err) {
		// Ignore if file doesn't exist
		if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
			throw err;
		}
	}
}
