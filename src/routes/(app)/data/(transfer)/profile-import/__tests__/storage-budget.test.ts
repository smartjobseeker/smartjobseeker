/**
 * Whether an archive's pictures fit is asked up front, except when they replace
 * a library: only the import knows how much of the old one really goes.
 */
import { error, isRedirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	quota: vi.fn(),
	importData: vi.fn(),
	data: {} as Record<string, unknown>
}));

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));
vi.mock('../../../../profile/utils', () => ({ getSelectedProfileId: async () => 12 }));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	consumeUploadQuota: async () => null,
	UPLOAD_LIMIT_MESSAGE: ''
}));
vi.mock('#lib/server/billing/require-storage-quota.ts', () => ({
	requireStorageQuota: mocks.quota
}));
vi.mock('#lib/server/billing/credits.ts', () => ({ MATCH_CREDITS_ESTIMATE: null }));
vi.mock('#lib/server/profile/quota.ts', () => ({ profileQuotaFailure: async () => null }));
vi.mock('#lib/server/profile/import-profile-json.ts', () => ({}));
vi.mock('#lib/server/resume/profile-to-resume-data.ts', () => ({}));
vi.mock('#lib/server/resume/apply-diff.ts', () => ({}));
vi.mock('#lib/server/import-log.ts', () => ({}));
vi.mock('#lib/server/admin-access/request.ts', () => ({}));
vi.mock('#lib/server/export/index.ts', () => ({
	ImportArchiveTooLargeError: class extends Error {},
	validateExportData: () => true,
	importExportData: mocks.importData,
	parseExportZip: async () => ({
		data: mocks.data,
		mediaFiles: new Map(),
		libraryFiles: new Map([['media/a.png', Buffer.alloc(80)]])
	})
}));

import { actions } from '../+page.server';

async function restore(importMode: 'overwrite' | 'new') {
	const form = new FormData();
	form.set('file', new File(['zip'], 'archive.zip', { type: 'application/zip' }));
	form.set('importMode', importMode);
	try {
		return await actions.import({
			locals: { user: { id: 'user-1' } },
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
	vi.spyOn(console, 'log').mockImplementation(() => {});
	mocks.data = { scope: 'profile', media_library: { items: [{ archivePath: 'media/a.png' }] } };
	mocks.importData.mockResolvedValue({ profileId: 12 });
});

describe('the storage an archive takes', () => {
	it('is left to the import when it replaces a library', async () => {
		expect(await restore('overwrite')).toBe('done');
		expect(mocks.quota).not.toHaveBeenCalled();
		expect(mocks.importData.mock.calls[0][2]).toMatchObject({
			overwriteProfileId: 12,
			pictureBytes: 80
		});
	});

	it('says so when the import refuses it', async () => {
		mocks.importData.mockImplementation(async () => error(403, 'Storage limit reached'));
		expect(await restore('overwrite')).toMatchObject({
			status: 403,
			data: { error: 'Storage limit reached' }
		});
	});

	it('is asked before a new profile is made', async () => {
		mocks.quota.mockImplementation(async () => error(403, 'Storage limit reached'));
		expect(await restore('new')).toMatchObject({ status: 403 });
		expect(mocks.quota).toHaveBeenCalledWith('user-1', 80);
		expect(mocks.importData).not.toHaveBeenCalled();
	});
});
