/** Reading a CV calls a model, so the upload asks for credits before it does. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getBalance, parseResumeWithLLM, uploadFile } = vi.hoisted(() => ({
	getBalance: vi.fn(),
	parseResumeWithLLM: vi.fn(),
	uploadFile: vi.fn()
}));

vi.mock('#lib/server/billing/credits.ts', () => ({
	getBalance,
	outOfCreditsMessage: () => "You've used up your plan"
}));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	consumeUploadQuota: async () => null,
	UPLOAD_LIMIT_MESSAGE: ''
}));
vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));
vi.mock('#lib/server/files.ts', () => ({ uploadFile, deleteFile: vi.fn() }));
vi.mock('#lib/server/uploads/storage-quota-failure.ts', () => ({
	storageQuotaFailure: async () => null
}));
vi.mock('#lib/server/legal/special-categories.ts', () => ({
	checkSpecialCategoriesConsent: async () => null
}));
vi.mock('#lib/server/profile/quota.ts', () => ({ profileQuotaFailure: async () => null }));
vi.mock('#lib/server/profile/import-profile-json.ts', () => ({ importProfileFromJson: vi.fn() }));
vi.mock('#lib/server/profile/export.ts', () => ({ exportProfile: vi.fn() }));
vi.mock('#lib/server/resume/index.ts', () => ({
	createProfileFromResume: vi.fn(),
	extractTextFromFile: async () => 'Alex Morgan',
	getFormatName: () => 'PDF',
	isSupportedMimeType: () => true,
	mapJsonResumeToInternal: () => ({ basics: { name: 'Alex Morgan' } }),
	parseResumeWithLLM,
	validateJsonResume: vi.fn()
}));

import { actions } from './+page.server';

const upload = (file: File) => {
	const body = new FormData();
	body.set('file', file);
	return actions.upload({
		request: new Request('https://app.example.com/', { method: 'POST', body }),
		locals: { user: { id: 'u1', email: 'alex.morgan@example.com' } }
	} as unknown as Parameters<typeof actions.upload>[0]);
};
const pdf = () => new File(['%PDF'], 'cv.pdf', { type: 'application/pdf' });

describe('uploading a CV for a new profile', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		uploadFile.mockResolvedValue({ id: 'f1' });
		parseResumeWithLLM.mockResolvedValue({ basics: { name: 'Alex Morgan' } });
	});

	it('reads it for an account with credits', async () => {
		getBalance.mockResolvedValue({ available: 3 });
		expect(await upload(pdf())).toMatchObject({ success: true });
	});

	it('refuses in the form without them, before the file is kept or read', async () => {
		getBalance.mockResolvedValue({ available: 2 });
		expect(await upload(pdf())).toMatchObject({
			status: 403,
			data: { error: "You've used up your plan" }
		});
		expect(uploadFile).not.toHaveBeenCalled();
		expect(parseResumeWithLLM).not.toHaveBeenCalled();
	});

	it('takes a JSON Resume, which no model reads, at a zero balance', async () => {
		getBalance.mockResolvedValue({ available: 0 });
		const json = new File(['{}'], 'cv.json', { type: 'application/json' });
		expect(await upload(json)).toMatchObject({ success: true });
	});
});
