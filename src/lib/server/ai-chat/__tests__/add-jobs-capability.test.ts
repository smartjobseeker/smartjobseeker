/**
 * add_jobs over MCP: which calls it takes, what it reads a spreadsheet's
 * columns as with nobody to ask, and what it tells the agent. Finding and
 * writing the postings are their own modules' tests.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	findPostingsInFile: vi.fn(),
	findPostingsInText: vi.fn(),
	readJobUpload: vi.fn(),
	dropJobUpload: vi.fn(),
	addFoundPostings: vi.fn()
}));

vi.mock('#lib/server/jobs/find-postings.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/jobs/find-postings.ts')>();
	return {
		...actual,
		findPostingsInFile: mocks.findPostingsInFile,
		findPostingsInText: mocks.findPostingsInText
	};
});
vi.mock('#lib/server/jobs/job-uploads.ts', () => ({
	readJobUpload: mocks.readJobUpload,
	dropJobUpload: mocks.dropJobUpload
}));
vi.mock('#lib/server/jobs/add-job-batch.ts', () => ({
	addFoundPostings: mocks.addFoundPostings
}));

const { addJobs } = await import('../add-jobs-capability');
const { ApplyRefusal } = await import('../apply-refusal');
const { FindPostingsError } = await import('#lib/server/jobs/find-postings.ts');

const ACTOR = { profileId: 12, isStaff: false };
const TARGET = { id: 12, label: 'their jobs' };
const UPLOAD = '0f8fad5b-d9cb-469f-a165-70867728950e';
const BATCH = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

const apply = (fields: Record<string, unknown>) => addJobs.apply(TARGET, fields, {}, ACTOR);

const added = (over: Record<string, unknown> = {}) => ({
	batchId: BATCH,
	added: [
		{ id: 501, title: 'Data Engineer', company: 'Acme Corp' },
		{ id: 502, title: 'Product Designer', company: 'Globex' }
	],
	held: [],
	unread: 0,
	untitled: 0,
	...over
});

beforeEach(() => {
	vi.clearAllMocks();
	mocks.addFoundPostings.mockResolvedValue(added());
});

describe('add_jobs validate', () => {
	it('takes the text or an upload id, and not both or neither', () => {
		expect(addJobs.validate({ jobs_text: 'A posting' }, {}).ok).toBe(true);
		expect(addJobs.validate({ jobs_upload_id: UPLOAD }, {}).ok).toBe(true);
		expect(addJobs.validate({}, {}).ok).toBe(false);
		expect(addJobs.validate({ jobs_text: '  ' }, {}).ok).toBe(false);
		expect(addJobs.validate({ jobs_text: 'A posting', jobs_upload_id: UPLOAD }, {}).ok).toBe(false);
	});

	it('refuses an upload id that is not one, and text too long to read', () => {
		expect(addJobs.validate({ jobs_upload_id: 'list.xlsx' }, {}).ok).toBe(false);
		expect(addJobs.validate({ jobs_text: 'x'.repeat(100_001) }, {}).ok).toBe(false);
	});
});

describe('add_jobs apply', () => {
	it('adds what the text holds and names every job, with the batch to take it back', async () => {
		mocks.findPostingsInText.mockResolvedValue({
			how: 'model',
			postings: [
				{ text: 'one', title: null },
				{ text: 'two', title: null }
			],
			dropped: 3,
			text: 'one two'
		});
		const target = await apply({ jobs_text: 'one two' });

		expect(mocks.addFoundPostings).toHaveBeenCalledWith(12, [
			{ text: 'one', title: null },
			{ text: 'two', title: null }
		]);
		expect(target).toMatchObject({ id: 501, path: `/jobs/import/add/${BATCH}` });
		const note = addJobs.appliedNote!(target!, null);
		expect(note).toContain('[501] Data Engineer at Acme Corp');
		expect(note).toContain('[502] Product Designer at Globex');
		expect(note).toContain('3 more were found');
		expect(note).toContain(`/jobs/import/add/${BATCH}`);
	});

	it('reads a spreadsheet by the columns as guessed, and spends the upload', async () => {
		mocks.readJobUpload.mockResolvedValue({ filename: 'upload.csv', bytes: new Uint8Array() });
		mocks.findPostingsInFile.mockResolvedValue({
			how: 'table',
			table: {
				columns: ['Functie', 'Opdrachtgever', 'Omschrijving'],
				rows: [['Data Engineer', 'Acme Corp', 'Build the pipelines.']],
				sheet: null,
				dropped: 0
			}
		});
		await apply({ jobs_upload_id: UPLOAD });

		const [, postings] = mocks.addFoundPostings.mock.calls[0];
		expect(postings).toHaveLength(1);
		expect(postings[0].given).toMatchObject({ title: 'Data Engineer', company: 'Acme Corp' });
		expect(mocks.dropJobUpload).toHaveBeenCalledWith(12, UPLOAD);
	});

	it('refuses a sheet with no column for the title or the description, adding nothing', async () => {
		mocks.readJobUpload.mockResolvedValue({ filename: 'upload.csv', bytes: new Uint8Array() });
		mocks.findPostingsInFile.mockResolvedValue({
			how: 'table',
			table: { columns: ['Ref', 'Rate'], rows: [['A1', '95']], sheet: null, dropped: 0 }
		});
		await expect(apply({ jobs_upload_id: UPLOAD })).rejects.toThrow(ApplyRefusal);
		expect(mocks.addFoundPostings).not.toHaveBeenCalled();
		expect(mocks.dropJobUpload).not.toHaveBeenCalled();
	});

	it('refuses an upload that is not there, or has been read', async () => {
		mocks.readJobUpload.mockResolvedValue(null);
		await expect(apply({ jobs_upload_id: UPLOAD })).rejects.toThrow(/no upload/);
	});

	it('refuses text that is no posting, and passes on why a file could not be read', async () => {
		mocks.findPostingsInText.mockResolvedValue({ how: 'none', postings: [], dropped: 0, text: '' });
		await expect(apply({ jobs_text: 'Lunch on Friday?' })).rejects.toThrow(/not read as a job/);

		mocks.findPostingsInText.mockRejectedValue(new FindPostingsError('Unreadable.'));
		await expect(apply({ jobs_text: 'x' })).rejects.toThrow(/Unreadable\. Nothing was added/);
	});

	it('refuses when every posting is already held, and says which', async () => {
		mocks.findPostingsInText.mockResolvedValue({
			how: 'short',
			postings: [{ text: 'one', title: null }],
			dropped: 0,
			text: 'one'
		});
		mocks.addFoundPostings.mockResolvedValue(
			added({
				batchId: null,
				added: [],
				held: [
					{
						title: 'Data Engineer',
						company: 'Acme Corp',
						job: { id: 77, title: 'Data Engineer', company: 'Acme Corp' }
					}
				]
			})
		);
		await expect(apply({ jobs_text: 'one' })).rejects.toThrow(
			/already on their jobs list[\s\S]*job 77/
		);
	});

	it('refuses text that read as no posting at all, without calling it a duplicate', async () => {
		mocks.findPostingsInText.mockResolvedValue({
			how: 'short',
			postings: [{ text: 'Lunch on Friday?', title: null }],
			dropped: 0,
			text: 'Lunch on Friday?'
		});
		mocks.addFoundPostings.mockResolvedValue(added({ batchId: null, added: [], untitled: 1 }));
		await expect(apply({ jobs_text: 'Lunch on Friday?' })).rejects.toThrow(/not read as a job/);
	});
});
