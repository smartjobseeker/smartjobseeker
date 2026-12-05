/**
 * Which sites an account may point an import task at: the published ones,
 * its own custom sites, and any one of the profile's tasks already uses.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPlatform = vi.fn();
const mockTask = vi.fn();
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			job_platforms: { findFirst: () => mockPlatform() },
			search_tasks: { findFirst: () => mockTask() }
		}
	}
}));

const { platformOpenTo } = await import('./access');

const me = { userId: 'me', profileId: 12 };

beforeEach(() => {
	mockPlatform.mockReset();
	mockTask.mockReset();
	mockTask.mockResolvedValue(undefined);
});

describe('platformOpenTo', () => {
	it('opens a published site to everyone', async () => {
		mockPlatform.mockResolvedValue({ status: 'published', created_by_user_id: null });
		expect(await platformOpenTo(7, me)).toBe(true);
	});

	it('opens a custom site to the account that added it', async () => {
		mockPlatform.mockResolvedValue({ status: 'draft', created_by_user_id: 'me' });
		expect(await platformOpenTo(7, me)).toBe(true);
	});

	it('keeps another account’s custom site closed', async () => {
		mockPlatform.mockResolvedValue({ status: 'draft', created_by_user_id: 'someone-else' });
		expect(await platformOpenTo(7, me)).toBe(false);
	});

	it('keeps a site nobody has published closed', async () => {
		mockPlatform.mockResolvedValue({ status: 'draft', created_by_user_id: null });
		expect(await platformOpenTo(7, me)).toBe(false);
	});

	// A task made before sites had an owner keeps the site it points at.
	it('opens a site one of the profile’s tasks already uses', async () => {
		mockPlatform.mockResolvedValue({ status: 'draft', created_by_user_id: null });
		mockTask.mockResolvedValue({ id: 3 });
		expect(await platformOpenTo(7, me)).toBe(true);
		expect(await platformOpenTo(7, { userId: 'me', profileId: null })).toBe(false);
	});

	it('opens any site to an admin, who tries one out before publishing it', async () => {
		mockPlatform.mockResolvedValue({ status: 'draft', created_by_user_id: 'someone-else' });
		expect(await platformOpenTo(7, { ...me, isAdmin: true })).toBe(true);
	});

	it('is closed for a site that does not exist, admin or not', async () => {
		mockPlatform.mockResolvedValue(undefined);
		expect(await platformOpenTo(7, me)).toBe(false);
		expect(await platformOpenTo(7, { ...me, isAdmin: true })).toBe(false);
	});
});
