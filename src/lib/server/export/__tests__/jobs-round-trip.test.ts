/**
 * The jobs of the full-account export, exported and imported again.
 *
 * export-columns.ts marks every column of `jobs` carried or left out, and the
 * type check holds the list to the schema. This checks the rest: which jobs
 * each choice takes along, that a job with a value in every column arrives
 * with each carried column, and that a job from a file never writes over a
 * posting that is already there.
 *
 * The schema is real and the database is not.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getTableColumns, getTableName, type Table } from 'drizzle-orm';

/** What a select on each table answers, by table name. Conditions are not read. */
const stored = new Map<string, Record<string, unknown>[]>();
/** Rows the importer asked to insert, by table. */
const inserted: { table: string; values: Record<string, unknown>; onConflict: boolean }[] = [];
let nextId = 1000;

vi.mock('#lib/server/db/index.ts', () => {
	const select = () => {
		let table = '';
		const chain: Record<string, unknown> = {};
		const self = () => chain;
		Object.assign(chain, {
			from: (t: Table) => {
				table = getTableName(t);
				return chain;
			},
			where: self,
			limit: self,
			then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
				Promise.resolve(stored.get(table) ?? []).then(res, rej)
		});
		return chain;
	};
	return {
		dbDirect: {
			select,
			insert: (table: Table) => ({
				values: (values: Record<string, unknown>) => {
					const row = { table: getTableName(table), values, onConflict: false };
					inserted.push(row);
					const done = Promise.resolve([{ id: nextId++ }]);
					return Object.assign(done, {
						returning: () => done,
						onConflictDoNothing: () => {
							row.onConflict = true;
							return done;
						}
					});
				}
			})
		}
	};
});

const access = { seeable: null as number | null, own: null as number | null };
vi.mock('#lib/server/jobs/job-access.ts', () => ({
	seeableJobByUrl: () => Promise.resolve(access.seeable),
	ownManualJobByUrl: () => Promise.resolve(access.own)
}));

const schema = await import('#lib/server/db/schema.ts');
const { JOB_COLUMNS } = await import('../export-columns');
const { buildJobsExport } = await import('../export-jobs');
const { importJob, newJobImportContext } = await import('../import-jobs');

const AT = new Date('2026-01-02T03:04:05.000Z');

/** A row with a value in every column, each of the kind its column holds. */
function fullRow(table: Table, overrides: Record<string, unknown> = {}): Record<string, unknown> {
	const row: Record<string, unknown> = {};
	const columns = getTableColumns(table) as Record<
		string,
		{ dataType: string; columnType: string; length?: number }
	>;
	for (const [name, column] of Object.entries(columns)) {
		if (column.dataType === 'date') row[name] = AT;
		else if (column.dataType === 'boolean') row[name] = true;
		else if (column.columnType === 'PgDoublePrecision') row[name] = 12.5;
		else if (column.dataType === 'number') row[name] = 7;
		else if (column.dataType === 'json') row[name] = { from: name };
		else if (column.columnType === 'PgDateString') row[name] = '2026-03-04';
		else row[name] = `${name} text`.slice(0, column.length ?? 255);
	}
	return { ...row, ...overrides };
}

const jobRow = (id: number) =>
	fullRow(schema.jobs, { id, job_platform_id: 3, source_url: `https://example.com/jobs/${id}` });

beforeEach(() => {
	inserted.length = 0;
	nextId = 1000;
	access.seeable = null;
	access.own = null;
	stored.clear();
	// 1 added by hand, 2 found and saved, 3 found and rejected, 4 the nightly
	// pick's, 5 applied to. The saved mark on 99 is a leftover of the shared
	// pool: the profile does not hold that job.
	stored.set('job_importers', [
		{ job_id: 1, source: 'manual' },
		{ job_id: 2, source: 'task' },
		{ job_id: 3, source: 'task' },
		{ job_id: 4, source: 'corpus' }
	]);
	stored.set('job_statuses', [
		{ job_id: 2, status: 'saved' },
		{ job_id: 3, status: 'rejected' },
		{ job_id: 99, status: 'saved' }
	]);
	stored.set('applications', [{ job_id: 5 }, { job_id: null }]);
	stored.set('jobs', [1, 2, 3, 4, 5].map(jobRow));
	stored.set('job_platforms', [{ id: 3, name: 'Example Board' }]);
});

const urls = (list: { source_url?: string }[]) =>
	list.map((job) => Number(job.source_url?.split('/').pop()));

describe('which jobs the export takes along', () => {
	it('by default, the ones added by hand or saved, beside the applied one', async () => {
		const { forApplications, others } = await buildJobsExport(1);
		expect([...forApplications.keys()]).toEqual([5]);
		expect(urls(others)).toEqual([1, 2]);
		expect(others.map((job) => [job.added, job.mark])).toEqual([
			['manual', undefined],
			['task', 'saved']
		]);
	});

	it('every job the profile holds, when asked for all', async () => {
		const { others } = await buildJobsExport(1, 'all');
		expect(urls(others)).toEqual([1, 2, 3, 4]);
		expect(others[2]).toMatchObject({ added: 'task', mark: 'rejected' });
		expect(others[3]).toMatchObject({ added: 'corpus' });
	});

	it('only the applied ones, when asked for those', async () => {
		const { forApplications, others } = await buildJobsExport(1, 'applied');
		expect(others).toEqual([]);
		expect([...forApplications.keys()]).toEqual([5]);
	});

	it('carries each carried column, the platform by name, and nothing else', async () => {
		const { forApplications } = await buildJobsExport(1);
		const job = JSON.parse(JSON.stringify(forApplications.get(5)));
		for (const [column, carry] of Object.entries(JOB_COLUMNS)) {
			if (carry) expect(job, column).toHaveProperty(column);
			else expect(job, column).not.toHaveProperty(column);
		}
		expect(job.platform).toBe('Example Board');
		// Held by applying alone: no import record and no mark to take along.
		expect(job).not.toHaveProperty('added');
		expect(job).not.toHaveProperty('mark');
	});
});

describe('a job imported again', () => {
	const context = () => newJobImportContext(2, 'user-2');

	async function exported(id: number) {
		const { forApplications, others } = await buildJobsExport(1, 'all');
		const job = forApplications.get(id) ?? others.find((o) => o.source_url?.endsWith(`/${id}`));
		return JSON.parse(JSON.stringify(job));
	}

	it('keeps no more of its texts than the app lets somebody type', async () => {
		const payload = { ...(await exported(2)), job_description: 'x'.repeat(250_000) };
		await importJob(payload, context());
		const made = inserted.find((row) => row.table === 'jobs')!.values;
		expect(made.job_description).toHaveLength(100_000);
	});

	it('is made for the profile alone, with every carried column', async () => {
		const payload = await exported(2);
		const id = await importJob(payload, context());
		expect(id).toBe(1000);

		const made = inserted.find((row) => row.table === 'jobs')!.values;
		const source = jobRow(2);
		for (const [column, carry] of Object.entries(JOB_COLUMNS)) {
			if (!carry) continue;
			const want = source[column];
			if (want instanceof Date) expect((made[column] as Date).getTime(), column).toBe(AT.getTime());
			else expect(made[column], column).toEqual(want);
		}
		expect(made).toMatchObject({ created_manually: true, job_platform_id: 3 });
		expect(made).not.toHaveProperty('id');
		expect(made).not.toHaveProperty('source_html_stripped');
		expect(made).not.toHaveProperty('description_compact');
		// A fraction of a week stays one.
		expect(made.salary_duration_weeks).toBe(12.5);

		expect(inserted.find((row) => row.table === 'job_importers')!.values).toEqual({
			job_id: 1000,
			profile_id: 2,
			source: 'task'
		});
		expect(inserted.find((row) => row.table === 'job_statuses')!.values).toMatchObject({
			job_id: 1000,
			profile_id: 2,
			status: 'saved'
		});
	});

	it('stays one the person added, and the nightly pick becomes a find', async () => {
		await importJob(await exported(1), context());
		await importJob(await exported(4), context());
		const sources = inserted
			.filter((row) => row.table === 'job_importers')
			.map((row) => row.values.source);
		expect(sources).toEqual(['manual', 'task']);
	});

	it('never writes over a posting the account already holds', async () => {
		access.seeable = 31;
		const id = await importJob(await exported(1), context());
		expect(id).toBe(31);
		expect(inserted.filter((row) => row.table === 'jobs')).toEqual([]);
		// Not the profile's own to edit, whatever the file says.
		expect(inserted.find((row) => row.table === 'job_importers')!.values).toMatchObject({
			job_id: 31,
			source: 'task'
		});
	});

	it('finds the job an earlier run made for the profile, and holds it once', async () => {
		access.own = 44;
		const id = await importJob(await exported(1), context());
		expect(id).toBe(44);
		expect(inserted.filter((row) => row.table === 'jobs')).toEqual([]);
		expect(inserted.every((row) => row.onConflict)).toBe(true);
	});
});

describe('a job someone wrote by hand', () => {
	const context = () => newJobImportContext(2, 'user-2');

	it('cannot name an id, a model call or a platform by number', async () => {
		await importJob(
			{
				id: 5,
				title: 'Engineer',
				created_manually: false,
				ai_chat_extraction: 12,
				job_platform_id: 3,
				source_html_stripped: '<html>',
				added: 'staff',
				mark: 'applied'
			},
			context()
		);
		const made = inserted.find((row) => row.table === 'jobs')!.values;
		expect(made).toMatchObject({
			title: 'Engineer',
			created_manually: true,
			job_platform_id: null
		});
		expect(made).not.toHaveProperty('id');
		expect(made).not.toHaveProperty('ai_chat_extraction');
		expect(made).not.toHaveProperty('source_html_stripped');
		// An unknown way in or mark is no way in or mark.
		expect(inserted.map((row) => row.table)).toEqual(['jobs']);
	});

	it('makes nothing from a job that says nothing', async () => {
		expect(await importJob({ status: 'published' }, context())).toBeNull();
		expect(await importJob('a job', context())).toBeNull();
		expect(inserted).toEqual([]);
	});
});
