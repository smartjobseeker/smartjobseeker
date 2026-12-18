/**
 * Delete a CV upload that could not be read, a week after it failed.
 *
 * `/api/resume/parse` stores the file before reading it, and keeps it when
 * reading fails: the import log names it (`import_logs.file_id`), so an admin
 * can open it and run the reader on it again (`/api/resume/reparse`) to find
 * out why. That is worth a week. After that the file is only someone's CV on
 * our disk, kept for no reason the user knows of, and nothing else ever
 * deleted it.
 *
 * A file goes when every log entry naming it is a `parse_error` and the
 * newest of them is older than `KEEP_DAYS`. So a file that also read well
 * once (a successful reparse) stays, and so does one an admin tried again
 * this week. The log entries stay too, with the file name and the error, and
 * lose only the link to the file.
 *
 * The other references a file can have are checked as the orphan reap checks
 * them (`notReferencedCondition`), so a file that something else came to use,
 * such as a profile's `source_cv`, is left alone.
 *
 * Clearing the log entries and deleting the `files` row happen in one
 * statement, so neither is left half done. The bytes are unlinked after it;
 * an unlink that fails leaves a blob no row names, which is what the reap's
 * scan of unnamed uploads finds.
 *
 * It refuses to run where `uploads/files` cannot be seen. `deleteUpload`
 * takes a missing file for one already gone, so in a process without the
 * uploads (the worker had none on a server until 2026-12-18) this would
 * delete every row and keep every file.
 *
 * Deletion is NOT reversible. Idempotent: a repeat pass finds nothing.
 */

import { stat } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import { queryRawDirect } from '#lib/server/db/index.ts';
import { deleteUpload } from '#lib/server/uploads/index.ts';
import { notReferencedCondition } from '#lib/server/uploads/reap.ts';

/** Days a failed CV upload is kept for debugging the import. */
export const KEEP_DAYS = 7;
export const DEFAULT_BATCH_LIMIT = 500;

export interface FailedUploadRetentionResult {
	/** `files` rows deleted. */
	rowsDeleted: number;
	/** True when the batch limit was hit, so more may remain. */
	moreRemaining: boolean;
	/** Blobs that could not be unlinked, with the reason. Never thrown. */
	failures: { path: string; error: string }[];
}

export interface FailedUploadRetentionOptions {
	/** Cap on files per pass; the caller's schedule catches up. */
	limit?: number;
	/** Test seam. */
	now?: Date;
}

/** Where `deleteUpload` will look, relative to the process's directory. */
const FILES_DIR = 'uploads/files';

async function requireUploadsDir(): Promise<void> {
	const dir = await stat(FILES_DIR).catch(() => null);
	if (!dir?.isDirectory()) {
		throw new Error(
			`${FILES_DIR} is not there from ${process.cwd()}: refusing to delete rows whose bytes would stay`
		);
	}
}

const UUID = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

export async function pruneFailedCvUploads(
	opts: FailedUploadRetentionOptions = {}
): Promise<FailedUploadRetentionResult> {
	const limit = opts.limit ?? DEFAULT_BATCH_LIMIT;
	const now = opts.now ?? new Date();
	const cutoff = new Date(now.getTime() - KEEP_DAYS * 24 * 60 * 60 * 1000);
	await requireUploadsDir();
	const notReferenced = await notReferencedCondition({ exceptImportLogs: true });

	// `failed` is MATERIALIZED so the uuid test runs before the cast below:
	// inlined, Postgres may cast a row the test would have dropped, and a
	// file_id that is not a uuid then fails the whole statement.
	const rows = await queryRawDirect<{ filename_disk: string | null }>(sql`
		WITH failed AS MATERIALIZED (
			SELECT DISTINCT l.file_id
			  FROM import_logs l
			 WHERE l.event = 'parse_error'
			   AND l.date_created < ${cutoff}
			   AND l.file_id ~* ${UUID}
			   AND NOT EXISTS (
			         SELECT 1 FROM import_logs o
			          WHERE o.file_id = l.file_id
			            AND (o.event <> 'parse_error' OR o.date_created >= ${cutoff}))
		), doomed AS (
			SELECT files.id
			  FROM files
			 WHERE files.id IN (SELECT file_id::uuid FROM failed)
			   AND ${notReferenced}
			 LIMIT ${limit}
		), cleared AS (
			UPDATE import_logs SET file_id = NULL
			 WHERE file_id IN (SELECT id::text FROM doomed)
		)
		DELETE FROM files
		 WHERE id IN (SELECT id FROM doomed)
		RETURNING filename_disk
	`);

	const failures: FailedUploadRetentionResult['failures'] = [];
	for (const row of rows) {
		if (!row.filename_disk) continue;
		const path = `files/${row.filename_disk}`;
		try {
			await deleteUpload(path);
		} catch (err) {
			failures.push({ path, error: err instanceof Error ? err.message : String(err) });
		}
	}

	return { rowsDeleted: rows.length, moreRemaining: rows.length === limit, failures };
}
