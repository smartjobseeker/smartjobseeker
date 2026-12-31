import { expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));

import { sitesNotRead } from '../unread-jobs';

const run = (platformId: number, unread: boolean) => ({
	platformId,
	platformName: `Site ${platformId}`,
	unread
});

it('counts the latest runs in a row, per site', () => {
	const sites = sitesNotRead([
		run(1, true),
		run(2, false),
		run(1, true),
		run(1, false),
		run(1, true),
		run(2, true)
	]);
	// Site 2 was read again since, so it is over there.
	expect(sites).toEqual([{ platformId: 1, platformName: 'Site 1', inARow: 2 }]);
});
