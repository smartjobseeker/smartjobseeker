/**
 * What the import page's actions hold a file to: the storage and the profile
 * limit of the plan, its size, how many at once and how many an hour.
 */
import { error, isRedirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	within: vi.fn(),
	wait: vi.fn(),
	room: vi.fn(),
	maxData: 1000,
	importData: vi.fn(),
	data: {} as Record<string, unknown>,
	texts: new Map<string, string>()
}));

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));
vi.mock('../../../../profile/utils', () => ({ getSelectedProfileId: async () => 12 }));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	consumeUploadQuota: mocks.wait,
	writeBudgetLimiter: { consumeKey: mocks.room },
	UPLOAD_LIMIT_MESSAGE: ''
}));
vi.mock('#lib/server/billing/credits.ts', () => ({ MATCH_CREDITS_ESTIMATE: null }));
vi.mock('#lib/server/profile/quota.ts', () => ({
	profileQuotaFailure: async () => null,
	withinProfileLimit: mocks.within
}));
vi.mock('#lib/server/profile/import-profile-json.ts', () => ({
	importProfileFromJson: mocks.importData
}));
vi.mock('#lib/server/resume/profile-to-resume-data.ts', () => ({}));
vi.mock('#lib/server/resume/apply-diff.ts', () => ({}));
vi.mock('#lib/server/import-log.ts', () => ({}));
vi.mock('#lib/server/admin-access/request.ts', () => ({}));
vi.mock('#lib/server/export/index.ts', () => ({
	ImportArchiveTooLargeError: class extends Error {},
	get MAX_IMPORT_DATA_BYTES() {
		return mocks.maxData;
	},
	validateExportData: () => true,
	validateSettingsExport: () => false,
	importExportData: mocks.importData,
	parseExportZip: async () => ({
		data: mocks.data,
		mediaFiles: new Map(),
		storedBytes: 80,
		documentTexts: mocks.texts
	})
}));

import { actions } from '../+page.server';
import { WRITE_BUDGET_MESSAGE } from '#lib/server/middleware/write-budget.ts';

async function restore(importMode: 'overwrite' | 'new', user = 'user-1') {
	const form = new FormData();
	form.set('file', new File(['zip'], 'archive.zip', { type: 'application/zip' }));
	form.set('importMode', importMode);
	try {
		return await actions.import({
			locals: { user: { id: user } },
			cookies: {},
			request: { formData: async () => form }
		} as never);
	} catch (e) {
		if (isRedirect(e)) return 'done';
		throw e;
	}
}

beforeEach(() => {
	vi.resetAllMocks();
	mocks.maxData = 1000;
	mocks.texts = new Map();
	mocks.wait.mockResolvedValue(null);
	mocks.room.mockResolvedValue(true);
	mocks.within.mockImplementation((_user: string, create: () => Promise<unknown>) => create());
	vi.spyOn(console, 'log').mockImplementation(() => {});
	mocks.data = { scope: 'profile', media_library: { items: [{ archivePath: 'media/a.png' }] } };
	mocks.importData.mockResolvedValue({ profileId: 12 });
});

describe('the storage an archive takes', () => {
	it.each(['overwrite', 'new'] as const)('is handed to the import whole (%s)', async (mode) => {
		expect(await restore(mode)).toBe('done');
		expect(mocks.importData.mock.calls[0][2]).toMatchObject({
			overwriteProfileId: mode === 'overwrite' ? 12 : undefined,
			storedBytes: 80
		});
	});

	it.each(['overwrite', 'new'] as const)('says so when it is refused (%s)', async (mode) => {
		mocks.importData.mockImplementation(async () => error(403, 'Storage limit reached'));
		expect(await restore(mode)).toMatchObject({
			status: 403,
			data: { error: 'Storage limit reached' }
		});
	});
});

// SEC-107: a zip of a few KB can hold megabytes of text, all of which becomes rows.
describe('the text in an archive', () => {
	it('is counted unpacked, its documents too', async () => {
		mocks.data = { scope: 'profile', notes: 'x'.repeat(3 * 1024) };
		mocks.texts = new Map([['documents/a.md', 'y'.repeat(5 * 1024)]]);
		mocks.maxData = 100_000;
		await restore('new');
		expect(mocks.room).toHaveBeenCalledExactlyOnceWith('user-1', 9);
	});

	it('brings nothing in past the budget', async () => {
		mocks.room.mockResolvedValue(false);
		expect(await restore('new')).toMatchObject({
			status: 429,
			data: { error: WRITE_BUDGET_MESSAGE }
		});
		expect(mocks.importData).not.toHaveBeenCalled();
	});

	it('is held in the import of a profile alone too', async () => {
		mocks.room.mockResolvedValue(false);
		const form = new FormData();
		form.set('file', new File(['{"profile":{}}'], 'a.json', { type: 'application/json' }));
		const answer = await actions.importJson({
			locals: { user: { id: 'user-1' } },
			cookies: {},
			request: { formData: async () => form }
		} as never);
		expect(answer).toMatchObject({ status: 429 });
		expect(mocks.importData).not.toHaveBeenCalled();
	});
});

describe('the profile limit', () => {
	it('is held around the import of a new profile, and not asked for an overwrite', async () => {
		await restore('overwrite');
		expect(mocks.within).not.toHaveBeenCalled();
		await restore('new');
		expect(mocks.within).toHaveBeenCalledWith('user-1', expect.any(Function));
	});
});

describe('how many imports run at once', () => {
	it('is two, and the next starts when one is done, failed or not', async () => {
		const fail: (() => void)[] = [];
		mocks.importData.mockImplementation(
			() => new Promise((_, reject) => fail.push(() => reject(new Error('no'))))
		);
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const all = ['user-1', 'user-2', 'user-3'].map((user) => restore('new', user));
		await vi.waitFor(() => expect(fail).toHaveLength(2));
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(fail).toHaveLength(2);
		fail[0]();
		await vi.waitFor(() => expect(fail).toHaveLength(3));
		fail[1]();
		fail[2]();
		expect(await Promise.all(all)).toMatchObject(Array(3).fill({ status: 500 }));
	});
});

describe('the small files and forms', () => {
	const MB = 1024 * 1024;
	const post = (action: 'importSettings' | 'applyDiff' | 'import', form: FormData) =>
		actions[action]({
			locals: { user: { id: 'user-1' } },
			cookies: {},
			request: { formData: async () => form }
		} as never);
	const withFile = (size: number) => {
		const form = new FormData();
		form.set('file', new File(['x'.repeat(size)], 'a.json', { type: 'application/json' }));
		form.set('importMode', 'new');
		return form;
	};
	const withPayload = (text: string) => {
		const form = new FormData();
		form.set('payload', text);
		return form;
	};

	it('refuses a settings file over 1 MB before reading it', async () => {
		expect(await post('importSettings', withFile(MB + 1))).toMatchObject({
			status: 400,
			data: { settingsError: expect.stringContaining('too large') }
		});
		// Read, and found not to be JSON.
		expect(await post('importSettings', withFile(MB))).toMatchObject({
			data: { settingsError: expect.not.stringContaining('too large') }
		});
	});

	// Two bytes a character: the limit is on what arrives, not on its length.
	it('refuses changes over 1 MB before reading them', async () => {
		expect(await post('applyDiff', withPayload('é'.repeat(MB / 2 + 1)))).toMatchObject({
			status: 400,
			data: { error: expect.stringContaining('too large') }
		});
	});

	it('refuses a JSON export over the ceiling of the data in an archive', async () => {
		mocks.maxData = 10;
		expect(await post('import', withFile(11))).toMatchObject({
			status: 400,
			data: { error: expect.stringContaining('too large') }
		});
	});

	it('counts each of them as an upload', async () => {
		mocks.wait.mockResolvedValue(60);
		expect(await post('importSettings', withFile(5))).toMatchObject({ status: 429 });
		expect(await post('applyDiff', withPayload('{}'))).toMatchObject({ status: 429 });
	});
});
