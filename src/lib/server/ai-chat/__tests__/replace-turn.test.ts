/** What the followup routes answer when the turn to replace can't go. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const trimVersionsFrom = vi.hoisted(() => vi.fn());
vi.mock('../entity-versions', async (importOriginal) => ({
	...(await importOriginal<typeof import('../entity-versions')>()),
	trimVersionsFrom
}));

import { POST_VERSIONS, SentVersionError, UnseenVersionError } from '../entity-versions';
import { removeReplacedTurn } from '../replace-turn';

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
