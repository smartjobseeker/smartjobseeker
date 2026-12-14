/**
 * The record of admin access: what a row keeps of a query string, which
 * repeats are held back, and that a failed write is not mistaken for a row.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockValues = vi.fn();
const mockInsert = vi.fn().mockReturnValue({ values: mockValues });
const mockUpdateWhere = vi.fn();
const mockSet = vi.fn().mockReturnValue({ where: mockUpdateWhere });
const mockUpdate = vi.fn().mockReturnValue({ set: mockSet });

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		insert: (...a: unknown[]) => mockInsert(...a),
		update: (...a: unknown[]) => mockUpdate(...a)
	}
}));

import {
	erasedAccountMark,
	forgetAccountInAccessLog,
	forgetRecordedReads,
	isRepeatRead,
	recordableQuery,
	REPEAT_WINDOW_MS,
	writeAdminAccess,
	type AdminAccessEntry
} from '../log';

function entry(over: Partial<AdminAccessEntry> = {}): AdminAccessEntry {
	return {
		kind: 'admin',
		adminUserId: 'admin-1',
		targetUserId: null,
		method: 'GET',
		route: '/(app)/admin/users',
		path: '/admin/users',
		query: null,
		action: null,
		subject: null,
		ipAddress: '203.0.113.7',
		userAgent: 'test',
		...over
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	mockInsert.mockReturnValue({ values: mockValues });
	mockValues.mockResolvedValue(undefined);
	mockUpdate.mockReturnValue({ set: mockSet });
	mockSet.mockReturnValue({ where: mockUpdateWhere });
	forgetRecordedReads();
});

describe('recordableQuery', () => {
	const read = (qs: string) => recordableQuery(new URLSearchParams(qs));

	it('returns the form action on its own', () => {
		expect(read('/suspend_account')).toEqual({ query: null, action: 'suspend_account' });
		expect(read('/impersonate&page=2')).toEqual({ query: 'page=2', action: 'impersonate' });
	});

	it('keeps the values that name a record, a page or a filter', () => {
		expect(read('fileId=3f2b8c1e-0a4d-4c8e-9b1a-5d6e7f8091a2').query).toBe(
			'fileId=3f2b8c1e-0a4d-4c8e-9b1a-5d6e7f8091a2'
		);
		expect(read('ticket=45&status=open&page=3').query).toBe('ticket=45&status=open&page=3');
	});

	it('records a search box by name only', () => {
		expect(read('q=alex.morgan%40example.com').query).toBe('q=~');
		expect(read('search=Alex+Morgan&page=1').query).toBe('search=~&page=1');
	});

	it('leaves out the value of a parameter nobody has decided on', () => {
		expect(read('note=call+her+back').query).toBe('note=~');
	});

	it('leaves out a kept parameter whose value is not an id or a keyword', () => {
		expect(read('id=alex.morgan%40example.com').query).toBe('id=~');
		expect(read('type=two+words').query).toBe('type=~');
	});

	it('drops a parameter whose name is not a plain word', () => {
		expect(read('a%40b.example=1&page=2').query).toBe('page=2');
	});

	it('is null for an empty query', () => {
		expect(read('')).toEqual({ query: null, action: null });
	});
});

describe('writeAdminAccess', () => {
	it('writes the row', async () => {
		await writeAdminAccess(entry({ targetUserId: 'user-9', action: 'impersonate' }));

		expect(mockValues).toHaveBeenCalledTimes(1);
		expect(mockValues.mock.calls[0][0]).toMatchObject({
			kind: 'admin',
			admin_user_id: 'admin-1',
			target_user_id: 'user-9',
			method: 'GET',
			path: '/admin/users',
			action: 'impersonate',
			ip_address: '203.0.113.7'
		});
	});

	it('holds back the same read inside the window, and writes it again after', async () => {
		const t0 = 1_000_000;
		await writeAdminAccess(entry(), t0);
		await writeAdminAccess(entry(), t0 + REPEAT_WINDOW_MS - 1);
		expect(mockValues).toHaveBeenCalledTimes(1);

		await writeAdminAccess(entry(), t0 + REPEAT_WINDOW_MS);
		expect(mockValues).toHaveBeenCalledTimes(2);
	});

	it('writes every write, however fast they follow', async () => {
		const post = entry({ method: 'POST', action: 'suspend_account' });
		await writeAdminAccess(post, 1);
		await writeAdminAccess(post, 2);
		expect(mockValues).toHaveBeenCalledTimes(2);
	});

	it.each([
		['another admin', { adminUserId: 'admin-2' }],
		['another account', { targetUserId: 'user-2' }],
		['another path', { path: '/admin/files' }],
		['another record on the same page', { query: 'fileId=abc' }],
		['another kind', { kind: 'as_user' as const }],
		// Someone else on the admin's session is what the record is for.
		['the same read from another address', { ipAddress: '198.51.100.9' }],
		['the same read from another browser', { userAgent: 'other' }]
	])('does not take %s for a repeat', async (_label, over) => {
		await writeAdminAccess(entry(), 1);
		await writeAdminAccess(entry(over), 2);
		expect(mockValues).toHaveBeenCalledTimes(2);
	});

	it('throws when the row cannot be written, and does not count it as recorded', async () => {
		mockValues.mockRejectedValueOnce(new Error('connection refused'));

		await expect(writeAdminAccess(entry(), 1)).rejects.toThrow('connection refused');
		expect(isRepeatRead(entry(), 2)).toBe(false);

		await writeAdminAccess(entry(), 2);
		expect(mockValues).toHaveBeenCalledTimes(2);
	});

	it('cuts what a client can make arbitrarily long', async () => {
		await writeAdminAccess(
			entry({ path: `/admin/${'x'.repeat(900)}`, userAgent: 'u'.repeat(600), method: 'PROPFINDX' })
		);
		const row = mockValues.mock.calls[0][0];
		expect(row.path).toHaveLength(500);
		expect(row.user_agent).toHaveLength(255);
		expect(row.method).toHaveLength(8);
	});
});

describe('forgetAccountInAccessLog', () => {
	it('replaces the id of the account that was looked at, and keeps the rows', async () => {
		await forgetAccountInAccessLog('user-9', 'abc123');

		expect(mockUpdate).toHaveBeenCalledTimes(1);
		expect(Object.keys(mockSet.mock.calls[0][0]).sort()).toEqual([
			'path',
			'query',
			'target_user_id'
		]);
		expect(erasedAccountMark('abc123')).toBe('erased:abc123');
	});

	it('never rewrites whose rights were used', async () => {
		// Deleting an account must not be a way to take its name off what it
		// did as an admin.
		await forgetAccountInAccessLog('admin-1', 'abc123');
		expect(mockSet.mock.calls[0][0]).not.toHaveProperty('admin_user_id');
	});

	it('does nothing for an empty id, which every path would match', async () => {
		await forgetAccountInAccessLog('', 'abc123');
		expect(mockUpdate).not.toHaveBeenCalled();
	});
});
