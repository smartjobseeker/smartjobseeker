/**
 * How many browsers run at once. Chrome is a stand-in: what matters is that a
 * slot comes back on every way out, since one that does not is gone until the
 * app restarts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { launch } = vi.hoisted(() => ({ launch: vi.fn() }));
vi.mock('patchright', () => ({ chromium: { launch } }));

import { launchBrowser as launchFor } from '../utils';

const launchBrowser = (owner = 'alex') => launchFor({ owner });

const fakeBrowser = () => {
	const context = { close: vi.fn(async () => {}) };
	return { context, newContext: vi.fn(async () => context), close: vi.fn(async () => {}) };
};
const settle = () => vi.advanceTimersByTimeAsync(1);

beforeEach(() => {
	vi.useFakeTimers();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	launch.mockReset();
	launch.mockImplementation(async () => fakeBrowser());
});
afterEach(async () => {
	// Whatever a test left open is overdue by now, so the next starts with none.
	vi.spyOn(console, 'error').mockImplementation(() => {});
	await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
	vi.useRealTimers();
});

/** Two open, and a third asked for. */
async function full() {
	launch.mockClear();
	const open = [await launchBrowser(), await launchBrowser()];
	const third = vi.fn();
	const waiting = launchBrowser().then(third);
	await settle();
	expect(third).not.toHaveBeenCalled();
	expect(launch).toHaveBeenCalledTimes(2);
	return { open, third, waiting };
}

describe('launchBrowser', () => {
	it('opens two at once, and the next when one closes', async () => {
		const { open, third } = await full();
		await open[0].close();
		await settle();
		expect(third).toHaveBeenCalledOnce();
	});

	it('gives one slot back for a context closed twice', async () => {
		const { open, third } = await full();
		const fourth = vi.fn();
		void launchBrowser().then(fourth);
		await open[0].close();
		await open[0].close();
		await settle();
		expect(third).toHaveBeenCalledOnce();
		expect(fourth).not.toHaveBeenCalled();
	});

	it('gives the slot back when Chrome does not start, or opens no context', async () => {
		for (let i = 0; i < 3; i++) {
			launch.mockRejectedValueOnce(new Error('no chrome'));
			await expect(launchBrowser()).rejects.toThrow('no chrome');
			const browser = fakeBrowser();
			browser.newContext.mockRejectedValueOnce(new Error('no context'));
			launch.mockResolvedValueOnce(browser);
			await expect(launchBrowser()).rejects.toThrow('no context');
			expect(browser.close).toHaveBeenCalled();
		}
		await full();
	});

	it('gives it back when closing the context fails', async () => {
		const broken = fakeBrowser();
		broken.context.close.mockRejectedValueOnce(new Error('gone'));
		launch.mockResolvedValueOnce(broken);
		const { open, third } = await full();
		await expect(open[0].close()).rejects.toThrow('gone');
		await settle();
		expect(broken.close).toHaveBeenCalled();
		expect(third).toHaveBeenCalledOnce();
	});

	it('lets somebody else go before the rest of a line, and ends the line at twenty', async () => {
		const { open } = await full();
		const line = Array.from({ length: 19 }, () => launchBrowser().catch(() => {}));
		await expect(launchBrowser()).rejects.toThrow('Too many');
		const other = vi.fn();
		void launchBrowser('sam').then(other);
		await open[0].close();
		await settle();
		expect(other).toHaveBeenCalledOnce();
		expect(line).toHaveLength(19);
	});

	it('closes one that hangs, so the rest get their turn', async () => {
		const said = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { third } = await full();
		await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
		expect(third).toHaveBeenCalledOnce();
		expect(said).toHaveBeenCalled();
	});
});
