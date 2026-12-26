import { beforeEach, describe, expect, it, vi } from 'vitest';

const { set, ownedText, touchProfile } = vi.hoisted(() => ({
	set: vi.fn(() => ({ where: async () => {} })),
	ownedText: vi.fn(),
	touchProfile: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: { update: () => ({ set }) } }));
vi.mock('#lib/server/texts/text-page.ts', () => ({
	ownedText,
	textTimeline: vi.fn(),
	versionActions: () => ({})
}));
vi.mock('#lib/server/profile/touch-profile.ts', () => ({ touchProfile }));
vi.mock('#lib/server/posts/posts.ts', () => ({
	createPostFromStory: vi.fn(),
	PostError: class extends Error {}
}));
vi.mock('#lib/server/profile/project-stories.ts', () => ({ storySubjectOptions: vi.fn() }));
vi.mock('#lib/server/profile/related-links.ts', () => ({ linksFor: vi.fn() }));

import { actions } from '../+page.server';

function post(action: 'saveTitle' | 'saveCategory', fields: Record<string, string>) {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	return actions[action]!({
		params: { id: '7' },
		request: { formData: async () => body }
	} as never);
}

const written = () => set.mock.calls.map(([values]: unknown[]) => values);

describe('the details of a story', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		ownedText.mockResolvedValue({ id: 7, profileId: 12 });
	});

	it('saves a title and leaves the category as it is', async () => {
		expect(await post('saveTitle', { title: ' The slow queue ' })).toEqual({ success: true });
		expect(written()).toEqual([{ title: 'The slow queue', date_updated: expect.any(Date) }]);
		expect(touchProfile).toHaveBeenCalledWith(12, { printed: false });
	});

	it('refuses an empty title', async () => {
		expect(await post('saveTitle', { title: '  ' })).toMatchObject({ status: 400 });
		expect(written()).toEqual([]);
	});

	it('saves a category and leaves the title as it is, and can clear it', async () => {
		await post('saveCategory', { category: 'teamwork' });
		await post('saveCategory', { category: '' });
		expect(written()).toEqual([
			{ category: 'teamwork', date_updated: expect.any(Date) },
			{ category: null, date_updated: expect.any(Date) }
		]);
	});

	it.each(['saveTitle', 'saveCategory'] as const)(
		"%s does nothing to a story that isn't the user's",
		async (action) => {
			ownedText.mockResolvedValue({ fail: { status: 404 } });
			expect(await post(action, { title: 'x', category: 'teamwork' })).toEqual({ status: 404 });
			expect(written()).toEqual([]);
		}
	);
});
