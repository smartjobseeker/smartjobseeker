/**
 * A print costs one credit, however many asked for it while it waited for a
 * browser: they all get the same one back.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	generate: vi.fn(),
	charge: vi.fn()
}));

vi.mock('#lib/server/profile/generate-version-pdfs.ts', () => ({
	generateVersionPdfs: mocks.generate
}));
vi.mock('#lib/server/billing/credits.ts', () => ({
	chargeCredits: mocks.charge,
	getBalance: vi.fn(),
	outOfCreditsMessage: vi.fn()
}));

import { generateChargedVersionPdfs } from '../charged-version-pdfs';

/** One print that waits until `done`, handed to everyone who asks meanwhile. */
function waitingPrint() {
	let done!: (made: boolean) => void;
	const print = new Promise<boolean>((resolve) => (done = resolve));
	mocks.generate.mockReturnValue(print);
	return { done: (made = true) => done(made) };
}

beforeEach(() => {
	vi.resetAllMocks();
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('generateChargedVersionPdfs', () => {
	it('charges once for a print two asked for while it waited', async () => {
		const print = waitingPrint();
		const first = generateChargedVersionPdfs('user-1', 12, 'frontend');
		const second = generateChargedVersionPdfs('user-1', 12, 'frontend');
		print.done();

		expect(await Promise.all([first, second])).toEqual([true, true]);
		expect(mocks.charge).toHaveBeenCalledExactlyOnceWith('user-1', 1, 'pdf_export', 'PDF export');
	});

	it('charges again for a new print of the same version', async () => {
		waitingPrint().done();
		await generateChargedVersionPdfs('user-1', 12, 'frontend');
		waitingPrint().done();
		await generateChargedVersionPdfs('user-1', 12, 'frontend');

		expect(mocks.charge).toHaveBeenCalledTimes(2);
	});

	it('charges no one when the shared print has no page to print', async () => {
		const print = waitingPrint();
		const both = [
			generateChargedVersionPdfs('user-1', 12, 'frontend'),
			generateChargedVersionPdfs('user-1', 12, 'frontend')
		];
		print.done(false);

		expect(await Promise.all(both)).toEqual([false, false]);
		expect(mocks.charge).not.toHaveBeenCalled();
	});
});
