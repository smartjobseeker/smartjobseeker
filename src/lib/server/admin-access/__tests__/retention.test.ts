/**
 * The prune that ends the record of admin access: the column the window is
 * read from, the batching, and a window setting that cannot be mistyped into
 * "delete everything".
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockLimit = vi.fn();
const mockWhereSelect = vi.fn().mockReturnValue({ limit: mockLimit });
const mockFrom = vi.fn().mockReturnValue({ where: mockWhereSelect });
const mockSelect = vi.fn().mockReturnValue({ from: mockFrom });
const mockWhereDelete = vi.fn();
const mockDelete = vi.fn().mockReturnValue({ where: mockWhereDelete });

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		select: (...a: unknown[]) => mockSelect(...a),
		delete: (...a: unknown[]) => mockDelete(...a)
	}
}));
vi.mock('drizzle-orm', () => ({
	lt: vi.fn((c: unknown, v: unknown) => ({ col: c, cutoff: v })),
	inArray: vi.fn((c: unknown, v: unknown) => ({ col: c, ids: v }))
}));
vi.mock('#lib/server/db/schema.ts', () => ({
	admin_access_log: { id: 'log.id', created_at: 'log.created_at' }
}));

import {
	adminAccessRetentionDays,
	DEFAULT_RETENTION_DAYS,
	pruneAdminAccessLog
} from '../retention';

const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
	vi.clearAllMocks();
	mockSelect.mockReturnValue({ from: mockFrom });
	mockFrom.mockReturnValue({ where: mockWhereSelect });
	mockWhereSelect.mockReturnValue({ limit: mockLimit });
	mockDelete.mockReturnValue({ where: mockWhereDelete });
	mockLimit.mockResolvedValue([]);
	mockWhereDelete.mockResolvedValue({ rowCount: 0 });
});

describe('pruneAdminAccessLog', () => {
	it('selects on when the row was written, the window back from now', async () => {
		const now = new Date('2027-06-01T12:00:00Z');

		await pruneAdminAccessLog({ days: 365, now });

		const where = mockWhereSelect.mock.calls[0][0] as { col: string; cutoff: Date };
		expect(where.col).toBe('log.created_at');
		expect(where.cutoff.getTime()).toBe(now.getTime() - 365 * DAY);
	});

	it('issues no delete when nothing is past the window', async () => {
		expect(await pruneAdminAccessLog({ days: 365 })).toEqual({
			rowsDeleted: 0,
			moreRemaining: false
		});
		expect(mockDelete).not.toHaveBeenCalled();
	});

	it('deletes exactly the selected rows and says when more remain', async () => {
		mockLimit.mockResolvedValueOnce([{ id: 1 }, { id: 2 }]);
		mockWhereDelete.mockResolvedValueOnce({ rowCount: 2 });

		const r = await pruneAdminAccessLog({ days: 365, limit: 2 });

		expect((mockWhereDelete.mock.calls[0][0] as { ids: number[] }).ids).toEqual([1, 2]);
		expect(r).toEqual({ rowsDeleted: 2, moreRemaining: true });
	});
});

describe('adminAccessRetentionDays', () => {
	it('is a year unless set', () => {
		expect(adminAccessRetentionDays(undefined)).toBe(DEFAULT_RETENTION_DAYS);
		expect(adminAccessRetentionDays('')).toBe(DEFAULT_RETENTION_DAYS);
		expect(DEFAULT_RETENTION_DAYS).toBe(365);
	});

	it('takes a whole number of days, and 0 for keeping everything', () => {
		expect(adminAccessRetentionDays('730')).toBe(730);
		expect(adminAccessRetentionDays('0')).toBe(0);
	});

	it.each(['-1', '1.5', 'a year', '365d'])(
		'falls back to the default for %s, and never to deleting at once',
		(raw) => {
			expect(adminAccessRetentionDays(raw)).toBe(DEFAULT_RETENTION_DAYS);
		}
	);
});
