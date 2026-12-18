/**
 * The pass that deletes a failed CV upload after a week. The statement itself
 * is checked against a real database by hand (see the commit); these pin what
 * the code around it does: the cutoff it asks for, the bytes it unlinks, and
 * that an unlink failing is reported rather than thrown.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

const h = vi.hoisted(() => ({
	queries: [] as SQL[],
	rows: [] as { filename_disk: string | null }[],
	deleteUpload: vi.fn(),
	uploadsThere: true
}));

vi.mock('node:fs/promises', () => ({
	stat: async () => {
		if (!h.uploadsThere) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
		return { isDirectory: () => true };
	}
}));

vi.mock('#lib/server/db/index.ts', () => ({
	queryRawDirect: async (q: SQL) => {
		h.queries.push(q);
		return h.rows;
	}
}));
vi.mock('#lib/server/uploads/index.ts', () => ({
	deleteUpload: (...a: unknown[]) => h.deleteUpload(...a)
}));
vi.mock('#lib/server/uploads/reap.ts', async () => {
	const { sql } = await import('drizzle-orm');
	return {
		notReferencedCondition: async (opts: { exceptImportLogs?: boolean }) =>
			opts.exceptImportLogs ? sql`TRUE` : sql`FALSE`
	};
});

const { pruneFailedCvUploads, KEEP_DAYS } = await import('../failed-upload-retention');

const dialect = new PgDialect();

beforeEach(() => {
	h.queries = [];
	h.rows = [];
	h.deleteUpload.mockReset().mockResolvedValue(undefined);
	h.uploadsThere = true;
});

describe('pruneFailedCvUploads', () => {
	it('keeps failures for a week', () => {
		expect(KEEP_DAYS).toBe(7);
	});

	it('asks for failures older than the cutoff, and clears their log links', async () => {
		const now = new Date('2026-12-18T12:00:00Z');
		await pruneFailedCvUploads({ now, limit: 50 });

		const { sql: text, params } = dialect.sqlToQuery(h.queries[0]);
		expect(text).toContain("l.event = 'parse_error'");
		expect(text).toContain('UPDATE import_logs SET file_id = NULL');
		expect(text).toContain('DELETE FROM files');
		// The reap's reference check, minus the import logs it clears itself.
		expect(text).toContain('TRUE');
		expect(params).toContainEqual(new Date('2026-12-11T12:00:00Z'));
		expect(params).toContain(50);
	});

	it('unlinks the bytes of each file it deleted', async () => {
		h.rows = [{ filename_disk: 'a.pdf' }, { filename_disk: null }, { filename_disk: 'b.docx' }];
		const r = await pruneFailedCvUploads();

		expect(r.rowsDeleted).toBe(3);
		expect(h.deleteUpload.mock.calls).toEqual([['files/a.pdf'], ['files/b.docx']]);
		expect(r.failures).toEqual([]);
	});

	it('reports an unlink that fails, and carries on', async () => {
		h.rows = [{ filename_disk: 'a.pdf' }, { filename_disk: 'b.pdf' }];
		h.deleteUpload.mockRejectedValueOnce(new Error('EACCES'));
		const r = await pruneFailedCvUploads();

		expect(r.failures).toEqual([{ path: 'files/a.pdf', error: 'EACCES' }]);
		expect(h.deleteUpload).toHaveBeenCalledTimes(2);
	});

	it('refuses to delete anything where it cannot see the uploads', async () => {
		h.uploadsThere = false;
		await expect(pruneFailedCvUploads()).rejects.toThrow(/refusing to delete/);
		expect(h.queries).toEqual([]);
	});

	it('says more remain when the batch was full', async () => {
		h.rows = [{ filename_disk: null }, { filename_disk: null }];
		expect((await pruneFailedCvUploads({ limit: 2 })).moreRemaining).toBe(true);
		expect((await pruneFailedCvUploads({ limit: 3 })).moreRemaining).toBe(false);
	});
});
