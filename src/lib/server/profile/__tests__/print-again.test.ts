import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ generate: vi.fn() }));
vi.mock('#lib/server/profile/generate-version-pdfs.ts', () => ({
	generateVersionPdfs: mocks.generate
}));

import { printAgain } from '../print-again';

beforeEach(() => {
	vi.resetAllMocks();
	vi.spyOn(console, 'error').mockImplementation(() => {});
	mocks.generate.mockResolvedValue(true);
});

describe('printAgain', () => {
	const pdfs = [
		{ slug: 'full-stack', template: null, locale: null },
		{ slug: 'full-stack', template: 'acme', locale: 'nl' }
	];

	it('goes on after one that fails, and says one did', async () => {
		mocks.generate.mockRejectedValueOnce(new Error('no browser'));
		expect(await printAgain(12, pdfs)).toBe(false);
		expect(mocks.generate).toHaveBeenLastCalledWith(12, 'full-stack', 'acme', 'nl');
	});

	it('is true when all are made', async () => {
		expect(await printAgain(12, pdfs)).toBe(true);
	});
});
