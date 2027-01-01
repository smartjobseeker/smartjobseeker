/**
 * Every download whose file name comes from a person, with a name a header
 * cannot hold as it is. Each route built the header by hand, and answered 500
 * for such a file.
 */
import { describe, expect, it, vi } from 'vitest';

const NAME = 'Życiorys – 履歴書.pdf';

// One row that passes for all of them: what each route looks up first is
// whether the file may be read, which is not under test here.
const row = {
	id: 1,
	user_id: 'user-1',
	file_id: 'file-1',
	file_name: NAME,
	file_type: 'pdf',
	filename_download: NAME,
	file: { filename_download: NAME },
	user_feedback_subscribers: []
};
vi.mock('#lib/server/posts/indexing.ts', () => ({ planAllowsIndexing: async () => true }));
vi.mock('#lib/server/db/index.ts', () => ({
	db: {},
	dbDirect: { query: new Proxy({}, { get: () => ({ findFirst: async () => row }) }) }
}));
vi.mock('#lib/server/files.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/files.ts')>()),
	getFile: async () => Buffer.from('pdf')
}));
vi.mock('../../../routes/(app)/profile/utils', () => ({ getSelectedProfileId: async () => 12 }));
vi.mock('#lib/server/admin-access/request.ts', () => ({ recordStaffAccess: vi.fn() }));
vi.mock('#lib/server/resume/index.ts', () => ({}));
vi.mock('#lib/server/import-log.ts', () => ({}));
vi.mock('#lib/server/export/index.ts', () => ({
	buildSettingsExport: async () => ({}),
	getProfileName: async () => 'łucja-海斗'
}));
vi.mock('#lib/server/profile/default.ts', () => ({
	getProfileForPublicPage: async () => ({ id: 12, profile_versions: [] })
}));
vi.mock('#lib/server/profile/export-files.ts', () => ({
	legacyExportFormat: (slug: string) => slug,
	getLatestExportWithFile: async () => ({
		export: { file_id: 'file-1' },
		buffer: Buffer.from('pdf')
	})
}));
vi.mock('#lib/server/profile/access-control.ts', () => ({
	checkProfileAccess: async () => ({ granted: true, allowed: true, versionId: 5 }),
	getVersionSlugById: async () => 'główna'
}));
vi.mock('#lib/server/auth/token-validation.ts', () => ({ incrementTokenVisit: vi.fn() }));

const event = {
	url: new URL('https://app.example.com/?fileId=file-1&feedbackId=1&logId=1&id=1&exportId=1'),
	params: { id: '1', slug: 'alex-morgan' },
	locals: { user: { id: 'user-1', is_admin: true } },
	cookies: {},
	request: new Request('https://app.example.com/')
};

describe('a download named in any script', () => {
	it.each([
		[
			'an application’s file',
			NAME,
			() => import('../../../routes/(app)/applications/[id]/activity/download/+server')
		],
		['a feedback file', NAME, () => import('../../../routes/api/feedback/[id]/files/+server')],
		[
			'a feedback file, for an admin',
			NAME,
			() => import('../../../routes/(app)/admin/feedback/+server')
		],
		['an imported resume', NAME, () => import('../../../routes/api/resume/reparse/+server')],
		[
			'a profile export',
			NAME,
			() => import('../../../routes/(app)/data/(transfer)/profile-export/download/+server')
		],
		[
			'a settings export',
			'łucja-海斗-settings.json',
			() => import('../../../routes/(app)/data/(transfer)/settings-export/download/+server')
		],
		[
			'a public resume',
			'alex-morgan-resume-główna.pdf',
			() => import('../../../routes/p/[slug]/resume.pdf/+server')
		],
		[
			'a public CV',
			'alex-morgan-cv-główna.pdf',
			() => import('../../../routes/p/[slug]/cv.pdf/+server')
		]
	])('%s', async (_what, name, load) => {
		const { GET } = (await load()) as unknown as { GET: (e: unknown) => Promise<Response> };
		const response = await GET(event);
		expect(response.status).toBe(200);
		expect(response.headers.get('Content-Disposition')).toContain(
			`filename*=UTF-8''${encodeURIComponent(name)}`
		);
	});
});
