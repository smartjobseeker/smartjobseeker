/** Deleting one profile, which need not be the open one. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { deleteProfile, getProfilesByUserId, getSelectedProfileId } = vi.hoisted(() => ({
	deleteProfile: vi.fn(async (_id: number) => {}),
	getProfilesByUserId: vi.fn(),
	getSelectedProfileId: vi.fn(async () => 1)
}));

vi.mock('#lib/server/profile/delete.ts', () => ({ deleteProfile }));
vi.mock('#lib/server/profile/user-profiles.ts', () => ({ getProfilesByUserId }));
vi.mock('../../../profile/utils', () => ({ getSelectedProfileId }));

import { actions, load } from '../+page.server';

type DeleteEvent = Parameters<typeof actions.delete>[0];
type LoadEvent = Parameters<typeof load>[0];

const deleteCookie = vi.fn();
const user = {
	id: 'u1',
	email: 'alex.morgan@example.com',
	is_approved: true,
	emailVerified: true
};

function submit(profileId: number, confirmName: string) {
	const body = new FormData();
	body.set('profileId', String(profileId));
	body.set('confirmName', confirmName);
	const url = new URL('http://localhost/data/settings?/delete');
	return actions.delete({
		request: new Request(url, { method: 'POST', body }),
		url,
		locals: { user },
		cookies: { delete: deleteCookie }
	} as unknown as DeleteEvent);
}

const open = (query: string) =>
	load({
		url: new URL(`http://localhost/data/settings${query}`),
		locals: { user }
	} as unknown as LoadEvent);

beforeEach(() => {
	vi.clearAllMocks();
	getProfilesByUserId.mockResolvedValue([
		{ id: 1, name: 'Alex Morgan', title: 'Developer' },
		{ id: 2, name: 'Alex Freelance', title: null },
		{ id: 3, name: null, title: null }
	]);
});

describe('the delete profile page', () => {
	it('is about the profile in the link', async () => {
		expect(await open('?id=2')).toMatchObject({
			profileToDelete: { id: 2, name: 'Alex Freelance' },
			isLastProfile: false
		});
	});

	it.each(['', '?id=99', '?id=nonsense'])('goes to the list for "%s"', async (query) => {
		await expect(open(query)).rejects.toMatchObject({ location: '/settings/profiles' });
	});
});

describe('deleting a profile', () => {
	it('leaves the open profile open when another one goes', async () => {
		await expect(submit(2, 'Alex Freelance')).rejects.toMatchObject({
			status: 303,
			location: '/settings/profiles'
		});
		expect(deleteProfile).toHaveBeenCalledExactlyOnceWith(2);
		expect(deleteCookie).not.toHaveBeenCalled();
	});

	it('opens another one when the open one goes', async () => {
		await expect(submit(1, 'Alex Morgan')).rejects.toMatchObject({
			location: '/settings/profiles?profile=2'
		});
		expect(deleteProfile).toHaveBeenCalledExactlyOnceWith(1);
		expect(deleteCookie).toHaveBeenCalled();
	});

	it('takes the label for a profile without a name', async () => {
		await expect(submit(3, 'Unnamed Profile')).rejects.toMatchObject({ status: 303 });
		expect(deleteProfile).toHaveBeenCalledExactlyOnceWith(3);
	});

	it("refuses someone else's profile, and a name that doesn't match", async () => {
		expect(await submit(99, 'Alex Morgan')).toMatchObject({ status: 404 });
		expect(await submit(2, 'Alex Morgan')).toMatchObject({ status: 400 });
		expect(deleteProfile).not.toHaveBeenCalled();
	});

	it('refuses the only profile', async () => {
		getProfilesByUserId.mockResolvedValue([{ id: 1, name: 'Alex Morgan', title: null }]);
		expect(await submit(1, 'Alex Morgan')).toMatchObject({ status: 400 });
		expect(deleteProfile).not.toHaveBeenCalled();
	});
});
