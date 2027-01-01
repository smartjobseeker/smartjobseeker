/**
 * The doors that take a file, or as much work as one, ask the upload limit
 * before they do it. Each is called past the limit: it says so and does nothing.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	wait: vi.fn(),
	work: vi.fn()
}));

vi.mock('#lib/server/middleware/rate-limit.ts', () => ({
	consumeUploadQuota: mocks.wait,
	repoLookupRateLimiter: { consumeKey: async () => true },
	uploadLimitResponse: (wait: number) =>
		new Response(null, { status: 429, headers: { wait: `${wait}` } }),
	UPLOAD_LIMIT_MESSAGE: 'Too many uploads'
}));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		query: {
			presentation_templates: { findFirst: async () => ({ id: 4, name: 'Theme' }) },
			profile_document_projects: { findMany: async () => [] }
		}
	}
}));
vi.mock('../../../../routes/(app)/profile/utils', () => ({ getSelectedProfileId: async () => 12 }));
vi.mock('#lib/server/media/items.ts', () => ({ createMediaItem: mocks.work }));
vi.mock('#lib/server/media/slots.ts', () => ({ SlotError: class extends Error {} }));
vi.mock('#lib/server/media/renditions.ts', () => ({
	itemForProfile: async () => ({ id: 9, kind: 'other', label: '' })
}));
vi.mock('#lib/server/export/index.ts', () => ({ buildProfileExport: mocks.work }));
vi.mock('#lib/server/utils/api-helpers.ts', () => ({
	parseIntParam: Number,
	requireAuth: () => ({ id: 'user-1' })
}));
vi.mock('#lib/server/profile/write-http.ts', () => ({ requireRowActor: async () => {} }));
vi.mock('#lib/server/billing/require-credits.ts', () => ({ requireCredits: async () => {} }));
vi.mock('#lib/server/documents/project-corpus.ts', () => ({
	parseProjectKind: () => 'side_project',
	loadProjectContext: async () => ({ profileId: 12, repoUrl: 'https://github.com/example/app' })
}));
vi.mock('#lib/server/github/app-auth.ts', () => ({ tokenForRepo: async () => null }));
vi.mock('#lib/server/github/repo-metadata.ts', () => ({
	parseGitHubRepoUrl: () => ({ owner: 'example', repo: 'app' }),
	fetchRepoMetadata: async () => ({ defaultBranch: 'main' }),
	fetchRepoHeadSha: async () => 'abcdef0123',
	fetchRepoArchive: mocks.work,
	GitHubFetchError: class extends Error {}
}));

const event = (fields: Record<string, string | File>, params = {}) => {
	const form = new FormData();
	for (const [name, value] of Object.entries(fields)) form.set(name, value);
	return {
		locals: { user: { id: 'user-1' } },
		cookies: {},
		params,
		request: { formData: async () => form, json: async () => ({}) }
	} as never;
};
const file = new File(['x'], 'a.png', { type: 'image/png' });

beforeEach(() => {
	mocks.wait.mockReset().mockResolvedValue(60);
	mocks.work.mockReset();
});

describe('past the upload limit', () => {
	it.each([
		[
			'an image for a portfolio theme',
			async () => {
				const { actions } = await import('../../../../routes/(app)/profile/portfolio/+page.server');
				const { THEME_MEDIA_SLOTS } = await import('#lib/media-library.ts');
				return actions.uploadAsset(
					event({ themeId: '4', slot: Object.keys(THEME_MEDIA_SLOTS)[0], file })
				);
			}
		],
		[
			'a new version of a picture',
			async () => {
				const { actions } =
					await import('../../../../routes/(app)/profile/media/[id]/+page.server');
				return actions.uploadVersion(event({ file }, { id: '9' }));
			}
		],
		[
			'an export',
			async () => {
				const { actions } =
					await import('../../../../routes/(app)/data/(transfer)/profile-export/+page.server');
				return actions.export(event({ scope: 'profile' }));
			}
		],
		[
			'a scan of a repository',
			async () => {
				const { POST } =
					await import('../../../../routes/api/project-repo/[kind]/[id]/import/+server');
				return POST(event({}, { kind: 'side_project', id: '1' }));
			}
		]
	])('%s is refused', { timeout: 30_000 }, async (_, call) => {
		expect(await call()).toMatchObject({ status: 429 });
		expect(mocks.wait).toHaveBeenCalledExactlyOnceWith('user-1');
		expect(mocks.work).not.toHaveBeenCalled();
	});
});
