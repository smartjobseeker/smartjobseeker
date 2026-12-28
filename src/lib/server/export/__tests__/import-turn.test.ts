/** An account has two imports here at most, and the third is refused before its file is read. */
import { expect, it, vi } from 'vitest';
import { withImportTurn } from '../import-slots';

it('refuses the third import of an account until one of the two is done', async () => {
	const finish: (() => void)[] = [];
	const slow = () => new Promise<string>((resolve) => finish.push(() => resolve('done')));
	const first = withImportTurn('user-1', slow);
	const second = withImportTurn('user-1', slow);

	const read = vi.fn(async () => 'read');
	expect(await withImportTurn('user-1', read)).toMatchObject({ status: 429 });
	expect(read).not.toHaveBeenCalled();
	expect(await withImportTurn('user-2', read)).toBe('read');

	finish[0]();
	expect(await first).toBe('done');
	expect(await withImportTurn('user-1', read)).toBe('read');
	finish[1]();
	await second;
});

it('gives the turn back when an import fails', async () => {
	const fails = () => withImportTurn('user-3', () => Promise.reject(new Error('broken')));
	for (let i = 0; i < 3; i++) await expect(fails()).rejects.toThrow('broken');
});
