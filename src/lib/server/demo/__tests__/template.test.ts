/**
 * Setting the demo template from a profile.
 *
 * The template used to be written over in place, and what a clone does not
 * carry stayed behind from the profile it held before: job matches, imported
 * postings, the model-call log. Set from another person's profile, every demo
 * then showed the first person's match explanations under the second one's
 * name. So the copy goes into a new profile and the old one is deleted, in
 * that order.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
	mockUsersFindFirst,
	mockProfilesFindMany,
	mockProfilesFindFirst,
	mockSet,
	mockClone,
	mockDeleteProfile,
	mockSignUp
} = vi.hoisted(() => ({
	mockUsersFindFirst: vi.fn(),
	mockProfilesFindMany: vi.fn(),
	mockProfilesFindFirst: vi.fn(),
	mockSet: vi.fn(),
	mockClone: vi.fn(),
	mockDeleteProfile: vi.fn(),
	mockSignUp: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			users: { findFirst: mockUsersFindFirst },
			profiles: { findMany: mockProfilesFindMany, findFirst: mockProfilesFindFirst }
		},
		update: () => ({
			set: (values: unknown) => {
				mockSet(values);
				return { where: () => Promise.resolve() };
			}
		})
	}
}));
vi.mock('#lib/server/auth/better-auth.ts', () => ({ auth: { api: { signUpEmail: mockSignUp } } }));
vi.mock('#lib/server/profile/delete.ts', () => ({ deleteProfile: mockDeleteProfile }));
vi.mock('../provision', () => ({ cloneProfileInto: mockClone }));

import { seedDemoTemplateFromProfile } from '../template';

describe('seedDemoTemplateFromProfile', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUsersFindFirst.mockResolvedValue({ id: 'template-user' });
		mockClone.mockResolvedValue(90);
		mockDeleteProfile.mockResolvedValue(undefined);
		mockProfilesFindFirst.mockResolvedValue({ name: 'Alex Morgan' });
	});

	it('copies into a new profile instead of writing over the old one', async () => {
		mockProfilesFindMany.mockResolvedValue([{ id: 11 }]);

		const result = await seedDemoTemplateFromProfile(20);

		expect(result).toEqual({ userId: 'template-user', profileId: 90 });
		// No overwriteProfileId: a profile written over keeps what the clone
		// does not carry.
		expect(mockClone).toHaveBeenCalledWith(20, 'template-user');
	});

	it('deletes the profile the template held before, after the new one exists', async () => {
		mockProfilesFindMany.mockResolvedValue([{ id: 11 }, { id: 12 }]);

		await seedDemoTemplateFromProfile(20);

		expect(mockDeleteProfile.mock.calls).toEqual([[11], [12]]);
		// Provisioning takes the template's lowest profile id, so there has to
		// be a whole profile at every moment.
		expect(mockDeleteProfile.mock.invocationCallOrder[0]).toBeGreaterThan(
			mockClone.mock.invocationCallOrder[0]
		);
	});

	it("gives the copy its source's name back once the old profile is gone", async () => {
		// Beside an old profile of the same name the import calls the copy
		// "Alex Morgan 2", and every demo would be made from that.
		mockProfilesFindMany.mockResolvedValue([{ id: 11 }]);

		await seedDemoTemplateFromProfile(20);

		expect(mockSet).toHaveBeenLastCalledWith({ name: 'Alex Morgan' });
		expect(mockSet.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
			mockDeleteProfile.mock.invocationCallOrder[0]
		);
	});

	it('keeps the old profile when the copy fails', async () => {
		mockProfilesFindMany.mockResolvedValue([{ id: 11 }]);
		mockClone.mockRejectedValue(new Error('import failed'));

		await expect(seedDemoTemplateFromProfile(20)).rejects.toThrow('import failed');

		expect(mockDeleteProfile).not.toHaveBeenCalled();
	});

	it('deletes nothing on a first seed', async () => {
		mockProfilesFindMany.mockResolvedValue([]);

		await seedDemoTemplateFromProfile(20);

		expect(mockDeleteProfile).not.toHaveBeenCalled();
	});
});
