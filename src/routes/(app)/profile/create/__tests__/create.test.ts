/** What the create actions take from the form: which CV file, how much text, and past which limit. */
import { error, isRedirect } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ create: vi.fn(), own: vi.fn(), within: vi.fn() }));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { query: { profiles: { findFirst: async () => undefined } } }
}));
vi.mock('#lib/server/files.ts', () => ({}));
const room = vi.hoisted(() => ({ left: true }));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	consumeUploadQuota: async () => null,
	slugChangeRateLimiter: { consumeKey: async () => true },
	writeBudgetLimiter: { consumeKey: async () => room.left }
}));
vi.mock('#lib/server/billing/credits.ts', () => ({}));
vi.mock('#lib/server/uploads/storage-quota-failure.ts', () => ({}));
vi.mock('#lib/server/legal/special-categories.ts', () => ({}));
vi.mock('#lib/server/profile/import-profile-json.ts', () => ({ importProfileFromJson: vi.fn() }));
vi.mock('#lib/server/profile/export.ts', () => ({ exportProfile: vi.fn() }));
vi.mock('#lib/server/profile/quota.ts', () => ({
	profileQuotaFailure: async () => null,
	withinProfileLimit: mocks.within
}));
vi.mock('#lib/server/resume/source-cv.ts', () => ({ ownUploadedCv: mocks.own }));
vi.mock('#lib/server/resume/index.ts', () => ({ createProfileFromResume: mocks.create }));

import { actions } from '../+page.server';
import { WRITE_BUDGET_MESSAGE } from '#lib/server/middleware/write-budget.ts';
import { importProfileFromJson } from '#lib/server/profile/import-profile-json.ts';

const user = { id: 'u1', email: 'alex@example.com' };
async function post(action: 'create' | 'manual' | 'import', fields: Record<string, string | File>) {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	try {
		return await actions[action]({
			request: { formData: async () => body },
			locals: { user },
			cookies: { set: vi.fn(), get: vi.fn() }
		} as never);
	} catch (e) {
		if (isRedirect(e)) return 'done';
		throw e;
	}
}
const data = JSON.stringify({ basics: { name: 'Alex Morgan' } });

beforeEach(() => {
	vi.resetAllMocks();
	mocks.create.mockResolvedValue({ success: true, profileId: 3 });
});

describe('create', () => {
	it('keeps the CV file only when the check says it is this user’s', async () => {
		mocks.own.mockResolvedValueOnce('file-1').mockResolvedValueOnce(undefined);
		await post('create', { data, fileId: 'file-1' });
		await post('create', { data, fileId: 'someone-elses' });
		expect(mocks.own).toHaveBeenLastCalledWith('someone-elses', user);
		expect(mocks.create.mock.calls.map((call) => call[2])).toEqual(['file-1', undefined]);
	});

	it('refuses more text than a CV holds before reading it', async () => {
		expect(await post('create', { data: 'x'.repeat(1024 * 1024 + 1) })).toMatchObject({
			status: 400,
			data: { error: 'That is more text than a CV can hold.' }
		});
	});
});

it('brings in no export past the account’s budget for text', async () => {
	room.left = false;
	const file = new File(['{"profile":{}}'], 'a.json', { type: 'application/json' });
	expect(await post('import', { file })).toMatchObject({
		status: 429,
		data: { error: WRITE_BUDGET_MESSAGE }
	});
	expect(importProfileFromJson).not.toHaveBeenCalled();
	room.left = true;
});

describe('the profile limit', () => {
	const refuse = async () => error(403, 'Profile limit reached');

	it('is shown in the form when the insert runs into it', async () => {
		mocks.create.mockImplementation(refuse);
		mocks.within.mockImplementation(refuse);
		const file = new File(['{"profile":{}}'], 'a.json', { type: 'application/json' });
		for (const refused of [
			await post('create', { data }),
			await post('manual', { name: 'Alex Morgan' }),
			await post('import', { file })
		]) {
			expect(refused).toMatchObject({ status: 403, data: { error: 'Profile limit reached' } });
		}
	});
});
