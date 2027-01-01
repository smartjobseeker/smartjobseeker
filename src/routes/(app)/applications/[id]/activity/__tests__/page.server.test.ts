/**
 * Tests for the Activity tab form actions.
 *
 * Descended from the Interviews tab's tests, but the create contract inverted
 * and the assertions had to invert with it. That tab REQUIRED a title and a
 * known `record_type` and rejected anything else; the composer asks for
 * neither, because every one of those is derived and stays editable. So the
 * old "requires a title" / "rejects a missing record type" cases are gone on
 * purpose — keeping them would have pinned the behaviour this feature exists
 * to remove.
 *
 * What still matters, and none of it is visible in the UI:
 *   1. Every action must fail closed — the application id comes from the URL,
 *      so each one re-resolves it against the caller's selected profile.
 *   2. Derivation must fill title, type, stage and date without being asked.
 *   3. `update` must treat an absent field as "leave alone", not "clear".
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockAppFindFirst = vi.fn();
const mockRecordFindFirst = vi.fn();
const mockRecordFindMany = vi.fn();
const mockReturning = vi.fn();
const mockValues = vi.fn().mockReturnValue({
	returning: (...a: unknown[]) => mockReturning(...a)
});
const mockInsert = vi.fn().mockReturnValue({
	values: (...a: unknown[]) => mockValues(...a)
});
const mockUpdateWhere = vi.fn().mockResolvedValue(undefined);
const mockUpdateSet = vi.fn().mockReturnValue({
	where: (...a: unknown[]) => mockUpdateWhere(...a)
});
const mockUpdate = vi.fn().mockReturnValue({
	set: (...a: unknown[]) => mockUpdateSet(...a)
});
const mockDeleteWhere = vi.fn().mockResolvedValue(undefined);
const mockDelete = vi.fn().mockReturnValue({
	where: (...a: unknown[]) => mockDeleteWhere(...a)
});
const mockGetSelectedProfileId = vi.fn();
const mockUploadFile = vi.fn();
const mockDeleteFile = vi.fn();
const mockExtract = vi.fn();
const mockDerive = vi.fn();
const mockConsumeUploadQuota = vi.fn();
const mockStorageQuotaFailure = vi.fn();

vi.mock('#lib/server/uploads/storage-quota-failure.ts', () => ({
	storageQuotaFailure: (...a: unknown[]) => mockStorageQuotaFailure(...a)
}));
// Reached through the status writer, which these actions do not use.
vi.mock('#lib/server/texts/version-marks.ts', () => ({
	markApplicationTextsSent: vi.fn(),
	unmarkApplicationTextsSent: vi.fn()
}));
// Reached through record-files, which the page uses for re-reading a file.
vi.mock('#lib/server/uploads/storage-room.ts', () => ({
	requireProfileStorageRoom: vi.fn()
}));

vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	consumeUploadQuota: (...a: unknown[]) => mockConsumeUploadQuota(...a),
	UPLOAD_LIMIT_MESSAGE: 'Too many uploads.'
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			applications: { findFirst: (...a: unknown[]) => mockAppFindFirst(...a) },
			application_records: {
				findFirst: (...a: unknown[]) => mockRecordFindFirst(...a),
				findMany: (...a: unknown[]) => mockRecordFindMany(...a)
			}
		},
		insert: (...a: unknown[]) => mockInsert(...a),
		update: (...a: unknown[]) => mockUpdate(...a),
		delete: (...a: unknown[]) => mockDelete(...a)
	}
}));

vi.mock('drizzle-orm', () => ({
	eq: vi.fn((_c: unknown, v: unknown) => v),
	and: vi.fn((...a: unknown[]) => a)
}));

vi.mock('#lib/server/db/schema.ts', () => ({
	applications: {
		id: 'applications.id',
		profile_id: 'applications.profile_id'
	},
	application_records: {
		id: 'ar.id',
		application_id: 'ar.application_id'
	}
}));

vi.mock('#lib/server/profile/selected-profile.ts', () => ({
	getSelectedProfileId: (...a: unknown[]) => mockGetSelectedProfileId(...a)
}));

vi.mock('#lib/server/files.ts', () => ({
	uploadFile: (...a: unknown[]) => mockUploadFile(...a),
	deleteFile: (...a: unknown[]) => mockDeleteFile(...a)
}));

vi.mock('#lib/server/ai-chat/application-activity.ts', () => ({
	extractRecordFile: (...a: unknown[]) => mockExtract(...a)
}));

// Mocked explicitly rather than left to fall into its own catch: derivation is
// best-effort by design, so an unmocked one would "pass" while doing nothing
// and the wiring assertions below would prove nothing.
vi.mock('#lib/server/ai-chat/record-derivation.ts', () => ({
	deriveRecordMetadata: (...a: unknown[]) => mockDerive(...a)
}));

// $lib/application-records is deliberately NOT mocked — the point of the type
// guard, and of the title derivation, is that they agree with the real list
// and the real function the UI uses.
import { digestHash } from '#lib/server/ai-chat/entry-digest.ts';
import { actions, load } from '../+page.server';

type Fields = Record<string, string>;

function createEvent(
	fields: Fields = {},
	opts: {
		user?: App.Locals['user'];
		params?: Record<string, string>;
		file?: File;
	} = {}
) {
	const fd = new FormData();
	for (const [key, value] of Object.entries(fields)) fd.set(key, value);
	if (opts.file) fd.set('file', opts.file);
	return {
		params: opts.params ?? { id: '1' },
		locals: { user: opts.user === undefined ? { id: 'user-1' } : opts.user },
		cookies: {},
		request: { formData: async () => fd }
	} as unknown as Parameters<NonNullable<typeof actions.create>>[0];
}

const typed: Fields = {
	content: 'Screening call went well\n\nThey pushed hard on caching.'
};

beforeEach(() => {
	vi.clearAllMocks();
	mockGetSelectedProfileId.mockResolvedValue(12);
	mockAppFindFirst.mockResolvedValue({
		id: 1,
		status: 'interviewing',
		status_step: null,
		interview_rounds: [{ kind: 'Screening', date: null, time: null, with: null }]
	});
	mockRecordFindFirst.mockResolvedValue({ id: 7, application_id: 1 });
	mockReturning.mockResolvedValue([{ id: 7 }]);
	mockValues.mockReturnValue({
		returning: (...a: unknown[]) => mockReturning(...a)
	});
	mockInsert.mockReturnValue({ values: (...a: unknown[]) => mockValues(...a) });
	mockUpdateWhere.mockResolvedValue(undefined);
	mockUpdateSet.mockReturnValue({
		where: (...a: unknown[]) => mockUpdateWhere(...a)
	});
	mockUpdate.mockReturnValue({ set: (...a: unknown[]) => mockUpdateSet(...a) });
	mockDeleteWhere.mockResolvedValue(undefined);
	mockDelete.mockReturnValue({ where: (...a: unknown[]) => mockDeleteWhere(...a) });
	mockUploadFile.mockResolvedValue({ id: 'file-uuid' });
	mockDeleteFile.mockResolvedValue(undefined);
	mockExtract.mockResolvedValue('extracted text');
	mockDerive.mockResolvedValue({});
	mockConsumeUploadQuota.mockResolvedValue(null);
	mockStorageQuotaFailure.mockResolvedValue(null);
});

/**
 * The ownership guard is shared by all four actions, so it is asserted against
 * each one rather than only where it was first written.
 */
describe.each([
	['create', () => actions.create!, typed],
	['extract', () => actions.extract!, { id: '7' }],
	['update', () => actions.update!, { id: '7', title: 'x' }],
	['delete', () => actions.delete!, { id: '7' }]
])('%s action — access guards', (_name, getAction, fields) => {
	it('rejects unauthenticated callers', async () => {
		const res = await getAction()(createEvent(fields, { user: null }));
		expect(res).toMatchObject({ status: 401 });
	});

	it('rejects when no profile is selected', async () => {
		mockGetSelectedProfileId.mockResolvedValueOnce(null);
		const res = await getAction()(createEvent(fields));
		expect(res).toMatchObject({ status: 400 });
	});

	it('rejects a non-numeric application id', async () => {
		const res = await getAction()(createEvent(fields, { params: { id: 'abc' } }));
		expect(res).toMatchObject({ status: 400 });
	});

	it('rejects an application owned by another profile', async () => {
		mockAppFindFirst.mockResolvedValueOnce(undefined);
		const res = await getAction()(createEvent(fields));
		expect(res).toMatchObject({ status: 404 });
		expect(mockInsert).not.toHaveBeenCalled();
		expect(mockUpdate).not.toHaveBeenCalled();
		expect(mockDelete).not.toHaveBeenCalled();
		expect(mockExtract).not.toHaveBeenCalled();
	});
});

describe('create action — derivation', () => {
	it('derives title, type, stage and date from nothing but the text', async () => {
		const res = await actions.create!(createEvent(typed));

		expect(res).toMatchObject({ success: true, createdId: 7 });
		expect(mockValues).toHaveBeenCalledWith(
			expect.objectContaining({
				application_id: 1,
				title: 'Screening call went well',
				// Typed text is the applicant's own writing.
				record_type: 'note',
				// The stage the application is in RIGHT NOW, not a guess: in
				// interviewing, the round it is at.
				step: 'Round 1 · Screening',
				file_id: null,
				extraction_status: 'none'
			})
		);
		const [[values]] = mockValues.mock.calls;
		expect(values.event_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});

	it('accepts an explicit type but never demands one', async () => {
		await actions.create!(createEvent({ ...typed, record_type: 'offer' }));
		expect(mockValues).toHaveBeenCalledWith(expect.objectContaining({ record_type: 'offer' }));
	});

	// An unknown value would render as the fallback label and never match a
	// filter. It falls back to the derived default rather than 400-ing, because
	// the user never typed it — only a stale client could send one.
	it('ignores an unknown type rather than storing it', async () => {
		await actions.create!(createEvent({ ...typed, record_type: 'gossip' }));
		expect(mockValues).toHaveBeenCalledWith(expect.objectContaining({ record_type: 'note' }));
	});

	it('rejects a submission with neither text nor a file', async () => {
		const res = await actions.create!(createEvent({ content: '   ' }));
		expect(res).toMatchObject({ status: 400 });
		expect(mockInsert).not.toHaveBeenCalled();
	});

	it('titles a file-only entry from its filename', async () => {
		const file = new File(['hello'], 'take-home-brief.pdf');
		const res = await actions.create!(createEvent({}, { file }));

		expect(res).toMatchObject({ needsExtraction: true });
		expect(mockValues).toHaveBeenCalledWith(
			expect.objectContaining({
				title: 'take-home-brief.pdf',
				// A file someone attached is far likelier received than written.
				record_type: 'message',
				file_id: 'file-uuid',
				extraction_status: 'pending'
			})
		);
	});

	it("refuses an attachment once the account's upload quota is spent", async () => {
		mockConsumeUploadQuota.mockResolvedValue(120);
		const file = new File(['hello'], 'take-home-brief.pdf');
		const res = await actions.create!(createEvent({}, { file }));

		expect(mockConsumeUploadQuota).toHaveBeenCalledWith('user-1');
		expect(res).toMatchObject({ status: 429 });
		expect(mockUploadFile).not.toHaveBeenCalled();
		expect(mockInsert).not.toHaveBeenCalled();
	});

	it("refuses an attachment the account's storage budget has no room for", async () => {
		const full = { status: 403, data: { error: 'Storage limit reached.' } };
		mockStorageQuotaFailure.mockResolvedValue(full);
		const file = new File(['hello'], 'take-home-brief.pdf');
		const res = await actions.create!(createEvent({}, { file }));

		expect(mockStorageQuotaFailure).toHaveBeenCalledWith('user-1', file.size);
		expect(res).toBe(full);
		expect(mockUploadFile).not.toHaveBeenCalled();
		expect(mockInsert).not.toHaveBeenCalled();
	});

	it('does not check storage for a typed entry', async () => {
		await actions.create!(createEvent(typed));
		expect(mockStorageQuotaFailure).not.toHaveBeenCalled();
	});

	it('does not count a typed entry against the upload quota', async () => {
		await actions.create!(createEvent(typed));
		expect(mockConsumeUploadQuota).not.toHaveBeenCalled();
	});

	it('does not ask for extraction when there is no file', async () => {
		const res = await actions.create!(createEvent(typed));
		expect(res).toMatchObject({ needsExtraction: false });
	});

	it('derives metadata for a typed entry straight away', async () => {
		await actions.create!(createEvent(typed));
		expect(mockDerive).toHaveBeenCalledWith(7, 12);
	});

	// A file-backed entry has no content until extraction runs, so deriving here
	// would read an empty string and waste the call.
	it('defers derivation for an upload until there is text', async () => {
		await actions.create!(createEvent({}, { file: new File(['x'], 'brief.pdf') }));
		expect(mockDerive).not.toHaveBeenCalled();
	});
});

describe('update action', () => {
	// The composer derives `step` and `event_date`, and the edit form does not
	// carry `step`. Treating absent as "clear" would silently wipe the stage on
	// every edit — the whole reason this is asserted.
	it('leaves fields the form did not carry alone', async () => {
		await actions.update!(createEvent({ id: '7', title: 'New title' }));

		const [[values]] = mockUpdateSet.mock.calls;
		expect(values.title).toBe('New title');
		expect(values.step).toBeUndefined();
		expect(values.event_date).toBeUndefined();
		expect(values.content).toBeUndefined();
	});

	it('clears a field the form carried as empty', async () => {
		await actions.update!(createEvent({ id: '7', title: 'New title', step: '' }));
		const [[values]] = mockUpdateSet.mock.calls;
		expect(values.step).toBeNull();
	});

	it('refuses a text longer than an entry holds', async () => {
		const content = 'a'.repeat(400_001);
		for (const action of [actions.create!, actions.update!]) {
			const res = await action(createEvent({ id: '7', title: 'x', content }));
			expect(res).toMatchObject({ status: 400 });
		}
		expect(mockInsert).not.toHaveBeenCalled();
		expect(mockUpdate).not.toHaveBeenCalled();
	});

	it('refuses a record belonging to another application', async () => {
		mockRecordFindFirst.mockResolvedValueOnce(undefined);
		const res = await actions.update!(createEvent({ id: '7', title: 'x' }));
		expect(res).toMatchObject({ status: 404 });
		expect(mockUpdate).not.toHaveBeenCalled();
	});
});

describe('delete action', () => {
	it('removes the attached blob along with the entry', async () => {
		mockRecordFindFirst.mockResolvedValueOnce({ id: 7, file_id: 'file-uuid' });
		await actions.delete!(createEvent({ id: '7' }));

		expect(mockDelete).toHaveBeenCalled();
		expect(mockDeleteFile).toHaveBeenCalledWith('file-uuid');
	});

	it('survives a blob that is already gone', async () => {
		mockRecordFindFirst.mockResolvedValueOnce({ id: 7, file_id: 'file-uuid' });
		mockDeleteFile.mockRejectedValueOnce(new Error('not found'));
		const res = await actions.delete!(createEvent({ id: '7' }));
		// The entry is what mattered; a missing blob must not fail the request.
		expect(res).toMatchObject({ success: true });
	});

	it('touches storage not at all for a typed entry', async () => {
		mockRecordFindFirst.mockResolvedValueOnce({ id: 7, file_id: null });
		await actions.delete!(createEvent({ id: '7' }));
		expect(mockDeleteFile).not.toHaveBeenCalled();
	});
});

describe('extract action', () => {
	it('re-authorizes the record against the application', async () => {
		mockRecordFindFirst.mockResolvedValueOnce(undefined);
		const res = await actions.extract!(createEvent({ id: '7' }));
		expect(res).toMatchObject({ status: 404 });
		expect(mockExtract).not.toHaveBeenCalled();
	});

	// An image or a scan yields no text. That is not an error: the entry and its
	// download still stand, and extractRecordFile has marked it "skipped" so
	// nothing retries it.
	it('reports an unreadable file as success with extracted false', async () => {
		mockExtract.mockResolvedValueOnce(null);
		const res = await actions.extract!(createEvent({ id: '7' }));
		expect(res).toMatchObject({ success: true, extracted: false });
	});

	it('derives once the extracted text exists', async () => {
		await actions.extract!(createEvent({ id: '7' }));
		expect(mockDerive).toHaveBeenCalledWith(7, 12);
	});

	it('skips derivation when nothing could be read', async () => {
		mockExtract.mockResolvedValueOnce(null);
		await actions.extract!(createEvent({ id: '7' }));
		expect(mockDerive).not.toHaveBeenCalled();
	});
});

describe('load', () => {
	const row = (id: number, content: string, gist: string, from = content) => {
		const entry = { record_type: 'transcript', event_date: '2026-09-14' };
		return {
			...entry,
			id,
			content,
			digest: { gist, facts: [] },
			digest_hash: digestHash({ ...entry, content: from })
		};
	};

	it("gives a long entry's gist, without its speaker labels", async () => {
		mockRecordFindMany.mockResolvedValueOnce([
			row(1, 'The whole call.', 'A call with the recruiter (SPEAKER_01) about the role.'),
			// Written before the text was edited, so it describes other text.
			row(2, 'The text as it is now.', 'What it used to say.', 'The text as it was.'),
			{ ...row(3, 'A short note.', ''), digest: null, digest_hash: null }
		]);
		const data = await load({
			parent: () => Promise.resolve({ application: { id: 1 } })
		} as unknown as Parameters<typeof load>[0]);
		expect(data).toMatchObject({
			recordGists: { 1: 'A call with the recruiter about the role.', 2: null, 3: null },
			recordContent: { 3: 'A short note.' }
		});
	});
});
