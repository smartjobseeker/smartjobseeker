/**
 * When a version's PDFs count as made. The caller charges on the answer, and a
 * page that came back as an error must not be printed over the last good file.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	profile: null as Record<string, unknown> | null,
	statuses: [] as number[],
	versions: [] as { slug: string; anonymous: boolean }[],
	order: [] as string[],
	store: vi.fn(),
	close: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { query: { profiles: { findFirst: async () => mocks.profile } } },
	inDirectTransaction: async (work: () => Promise<unknown>) => {
		mocks.order.push('begin');
		await work();
		mocks.order.push('commit');
	}
}));
vi.mock('#lib/server/browser/utils.ts', () => ({
	launchBrowser: async () => ({
		newPage: async () => ({
			setViewportSize: async () => {},
			evaluate: async () => {},
			goto: async () => {
				const status = mocks.statuses.shift() ?? 200;
				return { ok: () => status < 300, status: () => status };
			}
		}),
		close: mocks.close
	})
}));
vi.mock('#lib/server/profile/render-auth.ts', () => ({ authenticateRenderPage: vi.fn() }));
vi.mock('#lib/server/profile/anonymity.ts', () => ({
	holdVersions: async (_: number, lock: string) => mocks.order.push(lock),
	versionAnonymity: async () => {
		mocks.order.push('read');
		const now = mocks.versions.length > 1 ? mocks.versions.shift() : mocks.versions[0];
		return new Map(now ? [[7, now]] : []);
	}
}));
vi.mock('#lib/server/profile/page-breaks.ts', () => ({
	printKeepingEntriesWhole: async () => Buffer.from('%PDF')
}));
vi.mock('#lib/server/profile/exports.ts', () => ({ createProfileExport: mocks.store }));
vi.mock('#lib/server/utils/export-url-builder.ts', () => ({ buildExportUrl: () => '' }));

import { generateVersionPdfs } from '../generate-version-pdfs';
import { completeProfilePdf } from '../complete-profile-pdf';

beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
	mocks.profile = { slug: 'alex-morgan', name: 'Alex Morgan', user_id: 'user-1' };
	mocks.statuses = [];
	mocks.versions = [{ slug: 'frontend', anonymous: false }];
	mocks.order = [];
});

describe('generateVersionPdfs', () => {
	it('is true once the resume and the CV are stored', async () => {
		expect(await generateVersionPdfs(12, 'frontend')).toBe(true);
		expect(mocks.store.mock.calls.map(([file]) => file.exportType)).toEqual(['resume', 'cv']);
	});

	it('is false for a profile with no page to print', async () => {
		mocks.profile = { slug: null, name: 'Alex Morgan', user_id: 'user-1' };
		expect(await generateVersionPdfs(12, 'frontend')).toBe(false);
		expect(mocks.store).not.toHaveBeenCalled();
	});

	it.each([404, 500])('fails on a page that answers %i, and stores nothing', async (status) => {
		mocks.statuses = [status];
		await expect(generateVersionPdfs(12, 'frontend')).rejects.toThrow(`answered ${status}`);
		expect(mocks.store).not.toHaveBeenCalled();
		expect(mocks.close).toHaveBeenCalledOnce();
	});

	it.each([
		['made anonymous', { slug: 'frontend', anonymous: true }],
		['renamed and made anonymous', { slug: 'blind', anonymous: true }]
	])('stores nothing once the version was %s meanwhile', async (_, now) => {
		mocks.versions = [{ slug: 'frontend', anonymous: false }, now];
		await expect(generateVersionPdfs(12, 'frontend')).rejects.toThrow('was changed');
		expect(mocks.store).not.toHaveBeenCalled();
	});

	it('looks and stores while the versions are held', async () => {
		mocks.store.mockImplementation(async () => mocks.order.push('store'));
		await generateVersionPdfs(12, 'frontend');
		expect(mocks.order.slice(0, 6)).toEqual(['read', 'begin', 'share', 'read', 'store', 'commit']);
	});
});

describe('completeProfilePdf', () => {
	const print = () => completeProfilePdf({ slug: 'alex-morgan', userId: 'user-1', locale: null });

	it('prints the page', async () => {
		expect(String(await print())).toBe('%PDF');
	});

	it.each([404, 500])('fails on a page that answers %i', async (status) => {
		mocks.statuses = [status];
		await expect(print()).rejects.toThrow(`answered ${status}`);
		expect(mocks.close).toHaveBeenCalledOnce();
	});
});
