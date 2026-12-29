import { beforeEach, expect, it, vi } from 'vitest';

const { deleted, prune } = vi.hoisted(() => ({
	deleted: { value: [] as { id: number }[] },
	prune: vi.fn(async () => 0)
}));

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { delete: () => ({ where: () => ({ returning: async () => deleted.value }) }) }
}));
vi.mock('../people.ts', () => ({ pruneUnlinkedPeople: prune }));

import { deleteApplication } from '../delete.ts';

beforeEach(() => vi.clearAllMocks());

it('takes the people who were on it alone with it', async () => {
	deleted.value = [{ id: 1 }];
	expect(await deleteApplication(1, 7)).toBe(true);
	expect(prune).toHaveBeenCalledWith(7);
});

it('says so when there was none of theirs to delete', async () => {
	deleted.value = [];
	expect(await deleteApplication(1, 7)).toBe(false);
	expect(prune).not.toHaveBeenCalled();
});
