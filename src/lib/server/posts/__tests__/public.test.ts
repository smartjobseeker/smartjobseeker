import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));
vi.mock('../indexing', () => ({ planAllowsIndexing: vi.fn(), postIsIndexable: vi.fn() }));

import { pickTeasers, postsByProject, type PostTeaser } from '../public';

function teaser(id: number, over: Partial<PostTeaser> = {}): PostTeaser {
	return {
		id,
		title: `Post ${id}`,
		slug: `post-${id}`,
		summary: '',
		publishedAt: null,
		featured: false,
		coverUrl: null,
		language: null,
		subject: null,
		subjectKey: null,
		indexable: false,
		...over
	};
}

describe('pickTeasers', () => {
	it('puts featured posts first, then the latest, up to the limit', () => {
		const all = [teaser(1), teaser(2, { featured: true }), teaser(3), teaser(4)];
		expect(pickTeasers(all).map((p) => p.id)).toEqual([2, 1, 3]);
	});
});

describe('postsByProject', () => {
	it('groups posts under the project they are about, keeping their order', () => {
		const all = [
			teaser(1, { subjectKey: 'role_project:10', language: 'nl' }),
			teaser(2, { subjectKey: 'side_project:20' }),
			teaser(3, { subjectKey: 'role_project:10' })
		];
		expect(postsByProject(all)).toEqual({
			'role_project:10': [
				{ title: 'Post 1', slug: 'post-1', language: 'nl' },
				{ title: 'Post 3', slug: 'post-3', language: null }
			],
			'side_project:20': [{ title: 'Post 2', slug: 'post-2', language: null }]
		});
	});

	it('leaves out posts about a role, or about nothing the site shows', () => {
		expect(postsByProject([teaser(1, { subjectKey: 'role:1' }), teaser(2)])).toEqual({});
	});
});
