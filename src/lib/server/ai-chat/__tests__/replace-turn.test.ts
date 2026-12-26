/** What the followup routes answer when the turn to replace can't go. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { trimVersionsFrom, putVersionsBack } = vi.hoisted(() => ({
	trimVersionsFrom: vi.fn(),
	putVersionsBack: vi.fn()
}));
vi.mock('../entity-versions', async (importOriginal) => ({
	...(await importOriginal<typeof import('../entity-versions')>()),
	trimVersionsFrom,
	putVersionsBack
}));

import { POST_VERSIONS, SentVersionError, UnseenVersionError } from '../entity-versions';
import { removeReplacedTurn, writeInPlaceOf } from '../replace-turn';

describe('removeReplacedTurn', () => {
	beforeEach(() => vi.clearAllMocks());
	const remove = () =>
		removeReplacedTurn(POST_VERSIONS, 3, { replaceVersionId: 5, lastShownId: 8 });

	it('removes up to what the page showed', async () => {
		trimVersionsFrom.mockResolvedValue({ existed: true });
		expect(await remove()).toEqual({ existed: true });
		expect(trimVersionsFrom).toHaveBeenCalledWith(POST_VERSIONS, 3, 5, 8);
	});

	it.each([new SentVersionError(), new UnseenVersionError()])(
		'says why it may not',
		async (why) => {
			trimVersionsFrom.mockRejectedValue(why);
			await expect(remove()).rejects.toMatchObject({ status: 409, body: { message: why.message } });
		}
	);

	it('leaves any other error as it is', async () => {
		trimVersionsFrom.mockRejectedValue(new Error('No database'));
		await expect(remove()).rejects.toThrow('No database');
	});
});

describe('writeInPlaceOf', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		putVersionsBack.mockReset().mockResolvedValue(7);
	});
	const replaced = { kept: [], removed: [{ id: 5, content: 'The old one.' }] };
	const setAiChat = vi.fn(async () => {});
	const write = (
		turn: () => Promise<{ success: boolean }>,
		over: typeof replaced | null = replaced
	) => writeInPlaceOf(POST_VERSIONS, 3, over, setAiChat, turn);

	it('leaves the replaced turn out once the new one is written', async () => {
		expect(await write(async () => ({ success: true }))).toEqual({ success: true });
		expect(putVersionsBack).not.toHaveBeenCalled();
		expect(setAiChat).not.toHaveBeenCalled();
	});

	it('puts it back, thread and all, when the new one fails', async () => {
		expect(await write(async () => ({ success: false }))).toEqual({ success: false });
		expect(putVersionsBack).toHaveBeenCalledWith(POST_VERSIONS, 3, replaced);
		expect(setAiChat).toHaveBeenCalledWith(7);
	});

	it('puts it back when the new one throws', async () => {
		await expect(write(async () => Promise.reject(new Error('Down')))).rejects.toThrow('Down');
		expect(setAiChat).toHaveBeenCalledWith(7);
	});

	it('says why the turn failed when putting back fails too, and logs no text', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		putVersionsBack.mockRejectedValue(new Error('Failed query\nparams: The old one.'));
		expect(await write(async () => ({ success: false }))).toEqual({ success: false });
		expect(log).toHaveBeenCalledOnce();
		expect(log.mock.calls.flat().join(' ')).not.toContain('The old one.');
		log.mockRestore();
	});

	it('has nothing to put back for a message that replaces nothing', async () => {
		await write(async () => ({ success: false }), null);
		expect(putVersionsBack).not.toHaveBeenCalled();
	});
});
