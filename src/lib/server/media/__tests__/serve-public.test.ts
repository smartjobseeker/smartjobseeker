/** A picture is public while a public slot shows it, and its account is not shut out. */
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	rows: [] as { is_public: boolean; user_id: string | null }[],
	closed: vi.fn(),
	rendered: vi.fn()
}));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {},
	queryRawDirect: async () => mocks.rows
}));
vi.mock('#lib/server/files.ts', () => ({ getFile: vi.fn() }));
vi.mock('#lib/server/profile/access-control.ts', () => ({ publicPagesClosed: mocks.closed }));
vi.mock('../renditions', () => ({ ensureRendered: mocks.rendered }));
vi.mock('../render', () => ({ renderPreview: vi.fn() }));
vi.mock('node:fs/promises', () => ({ readFile: async () => Buffer.from('picture') }));

import { publicRendition } from '../serve';

const ID = '3f4a9c02-1b7e-4d51-9c8a-2e6f70b1d4aa';

beforeEach(() => {
	mocks.rows = [{ is_public: true, user_id: 'user-1' }];
	mocks.closed.mockReset().mockResolvedValue(false);
	mocks.rendered.mockReset().mockResolvedValue({ filenameDisk: 'a.webp', type: 'image/webp' });
});

it('serves one that a public slot shows', async () => {
	expect(await publicRendition(ID)).toMatchObject({ type: 'image/webp' });
	expect(mocks.closed).toHaveBeenCalledWith('user-1');
});

it('serves none of an account that is shut out', async () => {
	mocks.closed.mockResolvedValue(true);
	expect(await publicRendition(ID)).toBeNull();
	expect(mocks.rendered).not.toHaveBeenCalled();
});
