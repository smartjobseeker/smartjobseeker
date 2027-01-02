import { beforeEach, expect, test, vi } from 'vitest';

const ownedRendition = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/media/serve.ts', () => ({ ownedRendition }));

const { load } = await import('./+page.server');

const open = () =>
	Promise.resolve(
		load({ params: { renditionId: 'r1' }, locals: { user: { id: 'u1' } } } as never)
	).catch((thrown) => thrown);

beforeEach(() => ownedRendition.mockReset());

test('opens the page of the picture the slot shows', async () => {
	ownedRendition.mockResolvedValue({ item: { id: 7 } });
	expect(await open()).toMatchObject({ status: 302, location: '/profile/media/7' });
	expect(ownedRendition).toHaveBeenCalledWith('r1', 'u1');
});

test("opens the whole library for a picture that isn't theirs or is gone", async () => {
	ownedRendition.mockResolvedValue(null);
	expect(await open()).toMatchObject({ status: 302, location: '/profile/media' });
});
