/** Which contact details the application's resume tab offers to switch. */
import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ profile: vi.fn(), render: vi.fn() }));
vi.mock('#lib/server/profile/default.ts', () => ({ getProfileByIdentifier: mocks.profile }));
vi.mock('#lib/server/profile/public-document.ts', () => ({ renderDocument: mocks.render }));

import { documentToEdit } from '../document-to-edit.ts';

const site = (id: string, documents: string[]) => ({
	id,
	name: id,
	url: `https://${id}.example.com/alex`,
	documents
});

it('offers the other profiles of that kind of document, hidden ones included', async () => {
	mocks.profile.mockResolvedValue({
		profile_versions: [
			{ id: 5, slug: 'one', toggles: ['hide:other:both'], tag_word: null, extension_links: [] }
		],
		other_profiles: [site('both', ['resume', 'cv']), site('blog', ['cv']), site('none', [])]
	});
	mocks.render.mockResolvedValue({ document: 'resume' });
	const offered = async (docType: 'resume' | 'cv') => {
		const page = await documentToEdit({
			profileId: 1,
			docType,
			versionId: 5,
			templateSlug: null,
			lang: null,
			items: [],
			editable: true
		});
		return page!.contacts
			.filter(({ key }) => key.startsWith('other:'))
			.map(({ key, on }) => [key, on]);
	};

	expect(await offered('resume')).toEqual([['other:both', false]]);
	expect(await offered('cv')).toEqual([
		['other:both', false],
		['other:blog', true]
	]);
});
