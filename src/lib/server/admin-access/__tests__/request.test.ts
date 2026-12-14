/**
 * Which requests leave a row in the record of admin access, and what the row
 * says about them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockTicket = vi.fn();
const mockHolds = vi.fn();
const mockWrite = vi.fn();

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { query: { user_feedback: { findFirst: (...a: unknown[]) => mockTicket(...a) } } }
}));
vi.mock('#lib/server/jobs/job-access.ts', () => ({
	accountMaySeeJob: (...a: unknown[]) => mockHolds(...a)
}));
vi.mock('../log', async (importOriginal) => ({
	...(await importOriginal<typeof import('../log')>()),
	writeAdminAccess: (...a: unknown[]) => mockWrite(...a)
}));

import { gatedPath } from '#lib/server/auth/gated-path.ts';
import {
	adminAccessEntry,
	recordOrRefuse,
	recordStaffAccess,
	staffReachCovers,
	staffReachEntry
} from '../request';

type Flags = { id: string; is_admin?: boolean; is_staff?: boolean };

function event(opts: {
	routeId: string | null;
	path: string;
	method?: string;
	params?: Record<string, string>;
	user?: Flags | null;
	adminUser?: Flags | null;
}) {
	return {
		locals: { user: opts.user ?? null, adminUser: opts.adminUser ?? null },
		request: new Request(`https://sjs.example${opts.path}`, {
			method: opts.method ?? 'GET',
			headers: { 'user-agent': 'unit-test' }
		}),
		url: new URL(`https://sjs.example${opts.path}`),
		route: { id: opts.routeId },
		params: opts.params ?? {},
		getClientAddress: () => '203.0.113.7'
	} as unknown as Parameters<typeof adminAccessEntry>[0];
}

/** The entry the hook would get: it decides on the matched route. */
function entryFor(e: ReturnType<typeof event>) {
	return adminAccessEntry(e, gatedPath(e.route.id, e.url.pathname));
}

const ADMIN: Flags = { id: 'admin-1', is_admin: true };
const STAFF: Flags = { id: 'staff-1', is_staff: true };
const USER: Flags = { id: 'user-9' };

beforeEach(() => {
	vi.clearAllMocks();
	mockWrite.mockResolvedValue(undefined);
	mockHolds.mockResolvedValue(false);
	mockTicket.mockResolvedValue(undefined);
});

describe('adminAccessEntry', () => {
	it('records an admin page with the account its path names', () => {
		const e = event({
			routeId: '/(app)/admin/users/[id]',
			path: '/admin/users/user-9?/suspend_account',
			method: 'POST',
			params: { id: 'user-9' },
			user: ADMIN
		});

		expect(entryFor(e)).toEqual({
			kind: 'admin',
			adminUserId: 'admin-1',
			targetUserId: 'user-9',
			method: 'POST',
			route: '/(app)/admin/users/[id]',
			path: '/admin/users/user-9',
			query: null,
			action: 'suspend_account',
			subject: null,
			ipAddress: '203.0.113.7',
			userAgent: 'unit-test'
		});
	});

	it('records an admin endpoint, and keeps the id of what was asked for', () => {
		const e = event({
			routeId: '/(app)/admin/files/download',
			path: '/admin/files/download?fileId=3f2b8c1e-0a4d-4c8e-9b1a-5d6e7f8091a2',
			user: ADMIN
		});
		expect(entryFor(e)).toMatchObject({
			kind: 'admin',
			targetUserId: null,
			query: 'fileId=3f2b8c1e-0a4d-4c8e-9b1a-5d6e7f8091a2'
		});

		const api = event({
			routeId: '/api/admin/ai-chats',
			path: '/api/admin/ai-chats?id=7',
			user: ADMIN
		});
		expect(entryFor(api)).toMatchObject({ kind: 'admin', query: 'id=7' });
	});

	it('records every request made while an account is open as its user', () => {
		const e = event({
			routeId: '/(app)/applications/[id]',
			path: '/applications/55',
			params: { id: '55' },
			user: USER,
			adminUser: ADMIN
		});

		expect(entryFor(e)).toMatchObject({
			kind: 'as_user',
			adminUserId: 'admin-1',
			targetUserId: 'user-9',
			path: '/applications/55'
		});
	});

	it('names the admin, not the open account, on an admin page opened meanwhile', () => {
		const e = event({
			routeId: '/(app)/admin/users',
			path: '/admin/users?/stop_impersonate',
			method: 'POST',
			user: USER,
			adminUser: ADMIN
		});
		expect(entryFor(e)).toMatchObject({
			kind: 'admin',
			adminUserId: 'admin-1',
			targetUserId: null,
			action: 'stop_impersonate'
		});
	});

	it('leaves no row for an admin using their own account', () => {
		const e = event({ routeId: '/(app)/applications/[id]', path: '/applications/3', user: ADMIN });
		expect(entryFor(e)).toBeNull();
	});

	it('leaves no row for an account without the flag, whatever it asks for', () => {
		// The gate refuses these before the record is reached; this is the
		// record not vouching for a request the gate might one day let through.
		const e = event({ routeId: '/api/admin/session', path: '/api/admin/session', user: USER });
		expect(entryFor(e)).toBeNull();
		expect(
			entryFor(event({ routeId: '/(app)/admin/users', path: '/admin/users', user: STAFF }))
		).toBeNull();
	});

	it('leaves no row without a session, or for a path no route answers', () => {
		expect(entryFor(event({ routeId: '/(app)/admin/users', path: '/admin/users' }))).toBeNull();
		expect(entryFor(event({ routeId: null, path: '/admin/nothing-here', user: ADMIN }))).toBeNull();
	});
});

describe('staffReachEntry', () => {
	const job = (user: Flags | null, adminUser: Flags | null = null) =>
		event({
			routeId: '/(app)/jobs/[id]',
			path: '/jobs/123?/rematchJob',
			method: 'POST',
			params: { id: '123' },
			user,
			adminUser
		});

	it('records staff opening a job their account does not hold', async () => {
		expect(await staffReachEntry(job(STAFF))).toMatchObject({
			kind: 'staff',
			adminUserId: 'staff-1',
			subject: 'job:123',
			action: 'rematchJob',
			path: '/jobs/123'
		});
		expect(mockHolds).toHaveBeenCalledWith(123, 'staff-1');
	});

	it.each(['123abc', '0x7b', '1e2', '12 ', '-5', ''])(
		'writes the path down as sent when the job number is %j, which a handler may still read',
		async (raw) => {
			// `parseInt('123abc')` is 123: a stricter reading here would leave no
			// row for a job the page went on to open.
			const e = event({
				routeId: '/(app)/jobs/[id]',
				path: '/jobs/x',
				params: { id: raw },
				user: STAFF
			});
			const entry = await staffReachEntry(e);
			expect(entry).toMatchObject({ kind: 'staff' });
			expect(entry?.subject).toMatch(/^job:\?[\w.:-]*$/);
			expect(mockHolds).not.toHaveBeenCalled();
		}
	);

	it('does the same for a ticket number that is not plain digits', async () => {
		const e = event({
			routeId: '/api/feedback/[id]/reply',
			path: '/api/feedback/45x/reply',
			method: 'POST',
			params: { id: '45x' },
			user: ADMIN
		});
		expect(await staffReachEntry(e)).toMatchObject({ kind: 'staff', subject: 'ticket:?45x' });
		expect(mockTicket).not.toHaveBeenCalled();
	});

	it('leaves no row for a job the account holds', async () => {
		mockHolds.mockResolvedValue(true);
		expect(await staffReachEntry(job(STAFF))).toBeNull();
	});

	it('asks nothing for an account without a flag', async () => {
		expect(await staffReachEntry(job(USER))).toBeNull();
		expect(mockHolds).not.toHaveBeenCalled();
	});

	it('leaves it to the hook while an account is open as its user', async () => {
		expect(await staffReachEntry(job(USER, ADMIN))).toBeNull();
		expect(mockHolds).not.toHaveBeenCalled();
	});

	it('covers the endpoints under a job too', async () => {
		const e = event({
			routeId: '/api/jobs/[id]/rescrape',
			path: '/api/jobs/123/rescrape',
			method: 'POST',
			params: { id: '123' },
			user: ADMIN
		});
		expect(await staffReachEntry(e)).toMatchObject({ kind: 'staff', subject: 'job:123' });
	});

	it("records an admin on another person's support ticket, with whose it is", async () => {
		mockTicket.mockResolvedValue({ user_id: 'user-9', account_user_id: null });
		const e = event({
			routeId: '/api/feedback/[id]/files',
			path: '/api/feedback/45/files?fileId=abc',
			params: { id: '45' },
			user: ADMIN
		});
		expect(await staffReachEntry(e)).toMatchObject({
			kind: 'staff',
			subject: 'ticket:45',
			targetUserId: 'user-9',
			query: 'fileId=abc'
		});
	});

	it('names the account a mailed ticket was matched to', async () => {
		mockTicket.mockResolvedValue({ user_id: null, account_user_id: 'user-4' });
		const e = event({
			routeId: '/api/feedback/[id]/reply',
			path: '/api/feedback/46/reply',
			method: 'POST',
			params: { id: '46' },
			user: ADMIN
		});
		expect(await staffReachEntry(e)).toMatchObject({ targetUserId: 'user-4' });
	});

	it("leaves no row for an admin's own ticket, or for staff, who have no say there", async () => {
		mockTicket.mockResolvedValue({ user_id: 'admin-1', account_user_id: null });
		const own = event({
			routeId: '/api/feedback/[id]/reply',
			path: '/api/feedback/45/reply',
			method: 'POST',
			params: { id: '45' },
			user: ADMIN
		});
		expect(await staffReachEntry(own)).toBeNull();

		const staff = event({
			routeId: '/api/feedback/[id]/reply',
			path: '/api/feedback/45/reply',
			method: 'POST',
			params: { id: '45' },
			user: STAFF
		});
		expect(await staffReachEntry(staff)).toBeNull();
	});

	it('leaves other routes alone', async () => {
		const e = event({ routeId: '/(app)/jobs', path: '/jobs', user: STAFF });
		expect(await staffReachEntry(e)).toBeNull();
		expect(staffReachCovers('/(app)/jobs')).toBe(false);
		expect(staffReachCovers('/(app)/jobs/[id]')).toBe(true);
		expect(staffReachCovers('/(app)/jobs/[id]x')).toBe(false);
	});
});

describe('recordOrRefuse', () => {
	const adminPage = () =>
		event({ routeId: '/(app)/admin/users', path: '/admin/users', user: ADMIN });

	it('writes the row and lets the request go on', async () => {
		expect(await recordOrRefuse(adminPage(), '/admin/users')).toBeNull();
		expect(mockWrite).toHaveBeenCalledWith(
			expect.objectContaining({ kind: 'admin', path: '/admin/users' })
		);
	});

	it('writes the staff row for a route the table covers', async () => {
		const e = event({
			routeId: '/(app)/jobs/[id]',
			path: '/jobs/123',
			params: { id: '123' },
			user: STAFF
		});
		expect(await recordOrRefuse(e, '/jobs/[id]')).toBeNull();
		expect(mockWrite).toHaveBeenCalledWith(
			expect.objectContaining({ kind: 'staff', subject: 'job:123' })
		);
	});

	it('writes nothing for an ordinary request, signed in or not', async () => {
		const own = event({ routeId: '/(app)/jobs', path: '/jobs', user: USER });
		expect(await recordOrRefuse(own, '/jobs')).toBeNull();
		const anonymous = event({ routeId: '/(auth)/login', path: '/login' });
		expect(await recordOrRefuse(anonymous, '/login')).toBeNull();
		expect(mockWrite).not.toHaveBeenCalled();
	});

	it('refuses the request when its row cannot be written, and says why', async () => {
		mockWrite.mockRejectedValue(new Error('connection refused'));
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const report = vi.fn();

		const refusal = await recordOrRefuse(adminPage(), '/admin/users', report);

		expect(refusal?.status).toBe(503);
		expect(await refusal?.json()).toEqual({ error: expect.stringContaining('not carried out') });
		expect(report).toHaveBeenCalledWith(expect.objectContaining({ message: 'connection refused' }));
	});

	it('refuses when it cannot tell whether staff rights are in play', async () => {
		mockHolds.mockRejectedValue(new Error('connection refused'));
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const e = event({
			routeId: '/(app)/jobs/[id]',
			path: '/jobs/123',
			params: { id: '123' },
			user: STAFF
		});

		expect((await recordOrRefuse(e, '/jobs/[id]'))?.status).toBe(503);
	});
});

describe('recordStaffAccess', () => {
	const reparse = (user: Flags | null, adminUser: Flags | null = null) =>
		event({ routeId: '/api/resume/reparse', path: '/api/resume/reparse?logId=6', user, adminUser });

	it('writes what the handler says was opened', async () => {
		await recordStaffAccess(reparse(ADMIN), { subject: 'import_log:6', targetUserId: 'user-9' });

		expect(mockWrite).toHaveBeenCalledWith(
			expect.objectContaining({
				kind: 'staff',
				adminUserId: 'admin-1',
				targetUserId: 'user-9',
				subject: 'import_log:6',
				query: 'logId=6'
			})
		);
	});

	it('names the admin when an account is open as its user', async () => {
		await recordStaffAccess(reparse(USER, ADMIN), { subject: 'import_log:6' });
		expect(mockWrite).toHaveBeenCalledWith(expect.objectContaining({ adminUserId: 'admin-1' }));
	});

	it('refuses the request when the row cannot be written', async () => {
		mockWrite.mockRejectedValue(new Error('connection refused'));
		vi.spyOn(console, 'error').mockImplementation(() => {});

		await expect(
			recordStaffAccess(reparse(ADMIN), { subject: 'import_log:6' })
		).rejects.toMatchObject({ status: 503 });
	});
});
