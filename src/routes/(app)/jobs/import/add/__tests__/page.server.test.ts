/**
 * Tests for adding a job by hand, without an application.
 *
 * The form reading and the write are shared with /applications/new and
 * tested there (`applications/new/__tests__`, `applications/__tests__`). What
 * is this door's own is the duplicate check, and the part of it that fails
 * silently is which values it compares: the ones the job will be stored with,
 * so the parse's title counts when the user left the field blank, and does
 * not when they reviewed the parse and cleared it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetSelectedProfileId = vi.fn();
const mockParseJobDescription = vi.fn();
const mockParseCacheKey = vi.fn();
const mockRecallParse = vi.fn();
const mockInsertManualJob = vi.fn();
const mockFindHeldDuplicate = vi.fn();

vi.mock('../../../../profile/utils', () => ({
	getSelectedProfileId: (...a: unknown[]) => mockGetSelectedProfileId(...a)
}));
vi.mock('#lib/server/jobs/parse-job-description.ts', () => ({
	parseJobDescription: (...a: unknown[]) => mockParseJobDescription(...a)
}));
vi.mock('#lib/server/jobs/parse-cache.ts', () => ({
	parseCacheKey: (...a: unknown[]) => mockParseCacheKey(...a),
	recallParse: (...a: unknown[]) => mockRecallParse(...a)
}));
vi.mock('#lib/server/jobs/add-manual-job.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/jobs/add-manual-job.ts')>()),
	insertManualJob: (...a: unknown[]) => mockInsertManualJob(...a)
}));
vi.mock('#lib/server/jobs/held-duplicate.ts', () => ({
	findHeldDuplicate: (...a: unknown[]) => mockFindHeldDuplicate(...a)
}));
vi.mock('#lib/server/db/index.ts', () => ({ db: {}, dbDirect: {} }));

import { actions } from '../+page.server';

const TOKEN = 'matching-token';

function createEvent(
	fields: Record<string, string> = {},
	opts: { user?: App.Locals['user'] } = {}
) {
	const fd = new FormData();
	for (const [k, v] of Object.entries(fields)) fd.set(k, v);
	return {
		locals: { user: opts.user === undefined ? { id: 'user-1' } : opts.user },
		cookies: {},
		request: { formData: async () => fd }
	} as unknown as Parameters<NonNullable<typeof actions.default>>[0];
}

async function run(event: Parameters<NonNullable<typeof actions.default>>[0]) {
	try {
		return { redirect: null as unknown, result: await actions.default!(event) };
	} catch (e) {
		return { redirect: e, result: null };
	}
}

describe('add-job action', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockGetSelectedProfileId.mockResolvedValue(12);
		mockParseCacheKey.mockReturnValue(TOKEN);
		mockRecallParse.mockReturnValue(null);
		mockParseJobDescription.mockResolvedValue(null);
		mockInsertManualJob.mockResolvedValue(4100);
		mockFindHeldDuplicate.mockResolvedValue(null);
	});

	it('rejects unauthenticated', async () => {
		const { result } = await run(createEvent({ title: 'x' }, { user: null }));
		expect(result).toMatchObject({ status: 401 });
	});

	it('rejects when no profile is selected', async () => {
		mockGetSelectedProfileId.mockResolvedValue(null);
		const { result } = await run(createEvent({ title: 'x' }));
		expect(result).toMatchObject({ status: 400 });
	});

	// Unlike an application, a job with nothing in it is not something to add.
	it('refuses an empty form instead of adding an untitled job', async () => {
		const { result } = await run(createEvent({ salary_currency: 'USD' }));
		expect(result).toMatchObject({ status: 400 });
		expect(mockInsertManualJob).not.toHaveBeenCalled();
	});

	it('adds the job, linked and queued by the shared writer, and opens it', async () => {
		const { redirect } = await run(
			createEvent({ title: 'Data Engineer', company: 'Acme Corp', job_description: 'Posting' })
		);
		expect(mockInsertManualJob).toHaveBeenCalledWith(
			12,
			expect.objectContaining({ title: 'Data Engineer', company: 'Acme Corp' }),
			null,
			false
		);
		expect(redirect).toMatchObject({ status: 303, location: '/jobs/4100' });
	});

	it('stops at a job the profile already holds, and writes nothing', async () => {
		mockFindHeldDuplicate.mockResolvedValue({ id: 7, title: 'Data Engineer', company: 'Acme' });
		const { result } = await run(createEvent({ title: 'Data Engineer', company: 'Acme' }));
		expect(result).toMatchObject({ status: 409, data: { duplicate: { id: 7 } } });
		expect(mockInsertManualJob).not.toHaveBeenCalled();
	});

	it('adds it anyway on the second press', async () => {
		mockFindHeldDuplicate.mockResolvedValue({ id: 7, title: 'Data Engineer', company: 'Acme' });
		const { redirect } = await run(
			createEvent({ title: 'Data Engineer', company: 'Acme', add_anyway: '1' })
		);
		expect(mockFindHeldDuplicate).not.toHaveBeenCalled();
		expect(mockInsertManualJob).toHaveBeenCalled();
		expect(redirect).toMatchObject({ status: 303 });
	});

	it('compares on the parsed values where the user left a field blank', async () => {
		mockParseJobDescription.mockResolvedValue({
			title: 'Parsed Title',
			company: 'Parsed Co',
			source_url: 'https://jobs.example/1'
		});
		await run(createEvent({ job_description: 'Posting text' }));
		expect(mockFindHeldDuplicate).toHaveBeenCalledWith(12, {
			source_url: 'https://jobs.example/1',
			title: 'Parsed Title',
			company: 'Parsed Co'
		});
	});

	it('compares on what was reviewed, so a cleared field stays cleared', async () => {
		mockRecallParse.mockReturnValue({
			title: 'Parsed Title',
			company: 'Parsed Co',
			source_url: 'https://jobs.example/1'
		});
		await run(
			createEvent({ job_description: 'Posting text', parse_token: TOKEN, title: 'Edited' })
		);
		expect(mockFindHeldDuplicate).toHaveBeenCalledWith(12, {
			source_url: null,
			title: 'Edited',
			company: null
		});
		expect(mockParseJobDescription).not.toHaveBeenCalled();
	});
});
