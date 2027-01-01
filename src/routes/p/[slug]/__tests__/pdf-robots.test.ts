/** Which of a profile's PDFs search engines may keep. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ access: 'public', plan: true }));
vi.mock('#lib/server/profile/default.ts', () => ({
	getProfileForPublicPage: async () => ({ id: 1, user_id: 'owner-1', profile_versions: [] })
}));
vi.mock('#lib/server/profile/access-control.ts', () => ({
	checkProfileAccess: async () => ({ allowed: true, accessType: mocks.access, tokenId: 3 }),
	getVersionSlugById: async () => null
}));
vi.mock('#lib/server/auth/token-validation.ts', () => ({ incrementTokenVisit: async () => {} }));
vi.mock('#lib/server/posts/indexing.ts', () => ({ planAllowsIndexing: async () => mocks.plan }));
vi.mock('#lib/server/profile/export-files.ts', () => ({
	getLatestExportWithFile: async () => ({ export: { file_id: 'f' }, buffer: Buffer.from('pdf') }),
	legacyExportFormat: (version: string) => version
}));

import { GET as resume } from '../resume.pdf/+server';
import { GET as cv } from '../cv.pdf/+server';

beforeEach(() => void Object.assign(mocks, { access: 'public', plan: true }));

describe.each([
	['resume', resume],
	['cv', cv]
])('the %s', (_what, GET) => {
	const robots = async (etag?: string) => {
		const answer = await (GET as (event: unknown) => Promise<Response>)({
			params: { slug: 'alex' },
			url: new URL('https://jobs.example/p/alex/file.pdf'),
			locals: {},
			request: new Request('https://jobs.example', {
				headers: etag ? { 'if-none-match': etag } : {}
			})
		});
		return answer.headers.get('x-robots-tag');
	};

	it('is for them when it is public, on a plan that has that', async () => {
		expect(await robots()).toBeNull();
		mocks.plan = false;
		expect(await robots()).toContain('noindex');
	});

	// SEC-032
	it('is not when a share link opened it, a copy they have included', async () => {
		mocks.access = 'token';
		expect(await robots()).toContain('noindex');
		expect(await robots('"f"')).toContain('noindex');
	});
});
