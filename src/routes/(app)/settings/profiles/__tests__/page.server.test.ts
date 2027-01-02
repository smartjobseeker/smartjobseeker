/** Duplicating a profile from the list: whose it may be, and what a refusal looks like. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { error, fail } from '@sveltejs/kit';

const mocks = vi.hoisted(() => ({
	duplicateProfile: vi.fn(async (_id: number, _userId: string) => 9),
	getProfilesByUserId: vi.fn(async () => [{ id: 1, name: 'Alex Morgan' }]),
	profileQuotaFailure: vi.fn(async (): Promise<unknown> => null),
	consumeUploadQuota: vi.fn(async (): Promise<number | null> => null)
}));

vi.mock('#lib/server/profile/duplicate.ts', () => ({ duplicateProfile: mocks.duplicateProfile }));
vi.mock('#lib/server/profile/user-profiles.ts', () => ({
	getProfilesByUserId: mocks.getProfilesByUserId
}));
vi.mock('#lib/server/profile/quota.ts', () => ({
	profileQuotaFailure: mocks.profileQuotaFailure
}));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	consumeUploadQuota: mocks.consumeUploadQuota
}));

import { actions } from '../+page.server';

type DuplicateEvent = Parameters<typeof actions.duplicate>[0];

function duplicate(profileId: string) {
	const body = new FormData();
	body.set('profileId', profileId);
	const url = new URL('http://localhost/settings/profiles?/duplicate');
	return actions.duplicate({
		request: new Request(url, { method: 'POST', body }),
		url,
		locals: {
			user: { id: 'u1', email: 'alex.morgan@example.com', is_approved: true, emailVerified: true }
		}
	} as unknown as DuplicateEvent);
}

beforeEach(() => vi.clearAllMocks());

describe('duplicating a profile', () => {
	it('switches to the copy', async () => {
		await expect(duplicate('1')).rejects.toMatchObject({
			status: 303,
			location: '/settings/profiles?profile=9'
		});
		expect(mocks.duplicateProfile).toHaveBeenCalledExactlyOnceWith(1, 'u1');
	});

	it.each(['2', '', 'nonsense'])("refuses a profile that isn't theirs: %j", async (id) => {
		expect(await duplicate(id)).toMatchObject({ status: 404 });
		expect(mocks.duplicateProfile).not.toHaveBeenCalled();
	});

	it('refuses before copying when the plan has no room, or too many were made', async () => {
		mocks.profileQuotaFailure.mockResolvedValueOnce(fail(403, { error: 'Plan is full' }));
		expect(await duplicate('1')).toMatchObject({ status: 403, data: { error: 'Plan is full' } });
		mocks.consumeUploadQuota.mockResolvedValueOnce(60);
		expect(await duplicate('1')).toMatchObject({ status: 429 });
		expect(mocks.duplicateProfile).not.toHaveBeenCalled();
	});

	it("shows a limit the copy's files ran into, and hides any other error", async () => {
		mocks.duplicateProfile.mockImplementationOnce(async () => error(403, 'No storage left'));
		expect(await duplicate('1')).toMatchObject({
			status: 403,
			data: { error: 'No storage left' }
		});
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		mocks.duplicateProfile.mockRejectedValueOnce(new Error('insert into "profiles" failed'));
		expect(await duplicate('1')).toMatchObject({
			status: 500,
			data: { error: 'The profile could not be copied. Nothing was changed.' }
		});
		log.mockRestore();
	});
});
