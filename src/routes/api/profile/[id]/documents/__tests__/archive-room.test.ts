/** An uploaded archive is unpacked only as far as the plan has room for its text. */
import JSZip from 'jszip';
import { error, isHttpError } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ left: 0, save: vi.fn(), room: [] as number[] }));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { execute: async () => {} },
	inDirectTransaction: (work: () => unknown) => work()
}));
vi.mock('#lib/server/files.ts', () => ({}));
vi.mock('#lib/server/middleware/rate-limit.ts', () => ({ consumeUploadQuota: async () => null }));
vi.mock('#lib/server/utils/api-helpers.ts', () => ({
	parseIntParam: Number,
	requireAuth: () => ({ id: 'user-1' }),
	requireProfileAccess: async () => {}
}));
vi.mock('#lib/server/legal/special-categories.ts', () => ({
	checkSpecialCategoriesConsent: async () => null
}));
vi.mock('#lib/server/profile/project-ownership.ts', () => ({}));
vi.mock('#lib/server/billing/require-credits.ts', () => ({ requireCredits: async () => {} }));
vi.mock('#lib/server/billing/require-storage-quota.ts', () => ({
	requireStorageQuota: async () => {}
}));
vi.mock('#lib/server/billing/require-document-quota.ts', () => ({
	documentBytesLeft: async () => mocks.left,
	requireDocumentQuota: async (_user: string, bytes: number) => {
		if (bytes > mocks.left) error(403, 'Document storage limit reached');
	}
}));
vi.mock('#lib/server/documents/store.ts', () => ({
	saveExtractedProject: mocks.save,
	saveMediaProject: vi.fn(),
	setProjectSummary: vi.fn()
}));
vi.mock('#lib/server/documents/extract.ts', async (original) => {
	const real = await original<typeof import('#lib/server/documents/extract.ts')>();
	return {
		...real,
		extractUpload: (...[file, limits]: Parameters<typeof real.extractUpload>) => {
			mocks.room.push(limits?.maxTotalUncompressed ?? Infinity);
			return real.extractUpload(file, limits);
		}
	};
});
vi.mock('#lib/server/documents/summarize.ts', () => ({ summarizeProject: async () => null }));

import { POST } from '../+server';

async function upload(...sizes: number[]) {
	const form = new FormData();
	for (const [i, size] of sizes.entries()) {
		const zip = new JSZip();
		zip.file('notes.md', 'x'.repeat(size));
		const bytes = await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
		form.append('files', new File([bytes], `notes-${i}.zip`));
	}
	return POST({
		params: { id: '1' },
		locals: {},
		request: { formData: async () => form }
	} as never);
}

beforeEach(() => {
	mocks.room.length = 0;
	mocks.save.mockReset();
	mocks.save.mockResolvedValue({ id: 1, title: 'Notes' });
});

describe('an uploaded archive', () => {
	it('is stored when its text fits', async () => {
		mocks.left = 10_000;
		await upload(5_000);
		expect(mocks.save).toHaveBeenCalledOnce();
	});

	it('is unpacked into what the ones before it left', async () => {
		mocks.left = 10_000;
		await upload(6_000, 3_000, 500);
		expect(mocks.room).toEqual([10_000, 4_000, 1_000]);
	});

	it.each([
		['one holds more than there is room for', [20_000]],
		['two do together', [6_000, 6_000]]
	])('is refused as the plan is when %s', async (_, sizes) => {
		mocks.left = 10_000;
		const refused = await upload(...sizes).catch((e) => e);
		expect(isHttpError(refused, 403)).toBe(true);
		expect(mocks.save).not.toHaveBeenCalled();
	});
});
