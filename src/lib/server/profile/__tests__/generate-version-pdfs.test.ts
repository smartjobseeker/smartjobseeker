/**
 * When a version's PDFs count as made. The caller charges on the answer, and a
 * page that came back as an error must not be printed over the last good file.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	profile: null as Record<string, unknown> | null,
	statuses: [] as number[],
	versions: [] as { slug: string; anonymous: boolean; hidden?: string[] }[],
	order: [] as string[],
	browser: vi.fn(),
	opened: vi.fn(),
	store: vi.fn(),
	drop: vi.fn(async (_: unknown) => {}),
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
	launchBrowser: async (options: unknown) => {
		await mocks.browser(options);
		return {
			newPage: async () => ({
				setViewportSize: async () => {},
				evaluate: async () => {},
				goto: async () => {
					mocks.opened();
					const status = mocks.statuses.shift() ?? 200;
					return { ok: () => status < 300, status: () => status };
				}
			}),
			close: mocks.close
		};
	}
}));
vi.mock('#lib/server/profile/render-auth.ts', () => ({ authenticateRenderPage: vi.fn() }));
vi.mock('#lib/server/profile/anonymity.ts', async (original) => ({
	keepsMoreBack: (await original<typeof import('#lib/server/profile/anonymity.ts')>())
		.keepsMoreBack,
	holdVersions: async (_: number, lock: string) => mocks.order.push(lock),
	versionAnonymity: async () => {
		mocks.order.push('read');
		const now = mocks.versions.length > 1 ? mocks.versions.shift() : mocks.versions[0];
		const backend = { slug: 'backend', anonymous: false, hidden: [] };
		return new Map(now ? [[7, { hidden: [], ...now }] as const, [8, backend] as const] : []);
	}
}));
vi.mock('#lib/server/profile/page-breaks.ts', () => ({
	printKeepingEntriesWhole: async () => Buffer.from('%PDF')
}));
vi.mock('#lib/server/profile/exports.ts', () => ({
	createProfileExport: mocks.store,
	dropOlderVersionPdfs: mocks.drop
}));
vi.mock('#lib/server/profile/resume-templates.ts', () => ({
	getResumeTemplate: async (_: number, slug: string) => (slug === 'acme' ? { slug } : null)
}));
vi.mock('#lib/server/utils/export-url-builder.ts', () => ({ buildExportUrl: () => '' }));

import { generateVersionPdfs } from '../generate-version-pdfs';
import { completeProfilePdf } from '../complete-profile-pdf';

beforeEach(() => {
	vi.clearAllMocks();
	mocks.browser.mockReset();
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

	it('drops the older prints of the same document, and is done when that fails', async () => {
		mocks.drop.mockRejectedValueOnce(new Error('no'));
		expect(await generateVersionPdfs(12, 'frontend', 'acme', 'nl')).toBe(true);
		const of = { profileId: 12, exportFormat: 'frontend', template: 'acme', locale: 'nl' };
		expect(mocks.drop.mock.calls).toEqual([
			[{ ...of, exportType: 'resume' }],
			[{ ...of, exportType: 'cv' }]
		]);
	});

	// An import writes the record of what was sent, so it can name anything.
	it.each([
		['version', 'made-up', null, null],
		['template', 'frontend', 'made-up', null],
		['language', 'frontend', null, 'made-up']
	])('starts no browser for a %s that is not there', async (_, slug, template, locale) => {
		await expect(generateVersionPdfs(12, slug, template, locale)).rejects.toThrow('is no version');
		expect(mocks.browser).not.toHaveBeenCalled();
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
		[
			'told to hide the phone number',
			{ slug: 'frontend', anonymous: false, hidden: ['hide:phone'] }
		],
		['renamed and made anonymous', { slug: 'blind', anonymous: true }]
	])('stores nothing once the version was %s meanwhile', async (_, now) => {
		const then = { slug: 'frontend', anonymous: false };
		mocks.versions = [then, then, now];
		await expect(generateVersionPdfs(12, 'frontend')).rejects.toThrow('was changed');
		expect(mocks.store).not.toHaveBeenCalled();
	});

	it('prints nothing of a version that was renamed while it waited for a browser', async () => {
		mocks.versions = [
			{ slug: 'frontend', anonymous: false },
			{ slug: 'blind', anonymous: true }
		];
		await expect(generateVersionPdfs(12, 'frontend')).rejects.toThrow('was changed');
		expect(mocks.opened).not.toHaveBeenCalled();
		expect(mocks.store).not.toHaveBeenCalled();
		expect(mocks.close).toHaveBeenCalledOnce();
	});

	it('prints nothing when another version took the name meanwhile', async () => {
		mocks.versions = [
			{ slug: 'frontend', anonymous: false },
			{ slug: 'another', anonymous: false }
		];
		await expect(generateVersionPdfs(12, 'frontend')).rejects.toThrow('was changed');
		expect(mocks.store).not.toHaveBeenCalled();
	});

	it('names the file by what the version is once it prints', async () => {
		mocks.versions = [
			{ slug: 'frontend', anonymous: false },
			{ slug: 'frontend', anonymous: true }
		];
		await generateVersionPdfs(12, 'frontend');
		expect(mocks.store.mock.calls[0][0].filename).not.toContain('Alex');
	});

	it('goes by the name the profile has once it prints', async () => {
		mocks.browser.mockImplementation(async () => {
			mocks.profile = { slug: 'alex-m', name: 'Alex M', user_id: 'user-1' };
		});
		await generateVersionPdfs(12, 'frontend');
		expect(mocks.store.mock.calls[0][0].filename).toContain('Alex M ');
	});

	it('looks and stores while the versions are held', async () => {
		mocks.store.mockImplementation(async () => mocks.order.push('store'));
		await generateVersionPdfs(12, 'frontend');
		expect(mocks.order.slice(0, 7)).toEqual([
			'read',
			'read',
			'begin',
			'share',
			'read',
			'store',
			'commit'
		]);
	});
});

describe('asking for a print that is waiting for a browser', () => {
	/** Browsers handed out by the test, one `open()` at a time. */
	function heldBrowser() {
		const line: (() => void)[] = [];
		mocks.browser.mockImplementation(() => new Promise<void>((resolve) => line.push(resolve)));
		return {
			asked: () => mocks.browser.mock.calls.length,
			open: () => line.shift()!()
		};
	}

	it('waits once for the same document, and prints again what is asked after it started', async () => {
		const browser = heldBrowser();
		const first = generateVersionPdfs(12, 'frontend');
		const second = generateVersionPdfs(12, 'frontend');
		const dutch = generateVersionPdfs(12, 'frontend', null, 'nl');
		await vi.waitFor(() => expect(browser.asked()).toBe(2));
		expect(mocks.browser).toHaveBeenCalledWith(expect.objectContaining({ owner: 'user-1' }));

		browser.open();
		expect(await Promise.all([first, second])).toEqual([true, true]);
		expect(mocks.store).toHaveBeenCalledTimes(2);

		const later = generateVersionPdfs(12, 'frontend');
		await vi.waitFor(() => expect(browser.asked()).toBe(3));
		browser.open();
		browser.open();
		expect(await Promise.all([dutch, later])).toEqual([true, true]);
	});

	it('joins no print of another version, or of another profile', async () => {
		const browser = heldBrowser();
		const prints = [
			generateVersionPdfs(12, 'frontend'),
			generateVersionPdfs(12, 'backend').catch(() => false),
			generateVersionPdfs(13, 'frontend')
		];
		await vi.waitFor(() => expect(browser.asked()).toBe(3));
		for (const _ of prints) browser.open();
		await Promise.all(prints);
	});

	it('is not in the way of the next try when no browser came', async () => {
		mocks.browser.mockRejectedValueOnce(new Error('Too many'));
		await expect(generateVersionPdfs(12, 'frontend')).rejects.toThrow('Too many');
		expect(await generateVersionPdfs(12, 'frontend')).toBe(true);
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
