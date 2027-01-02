/**
 * What account erasure must do, and in what order.
 *
 * Three properties here are not obvious from reading `eraseAccount`, and all
 * three have a failure mode that is silent rather than loud:
 *
 * 1. **The file references are read before the delete.** Afterwards there is
 *    nothing left to read them from, so an erasure that collects late collects
 *    nothing and leaves every uploaded byte on disk — with the row that
 *    explained it gone, so nothing will ever find them again.
 * 2. **The six tables with a `user_id` and no foreign key are cleared
 *    explicitly.** `DELETE FROM users` cascades through 20 FKs and steps
 *    straight over these. Nothing errors; the rows simply stay.
 * 3. **The billing carve-out is stamped before the delete**, because the FK
 *    nulls `user_id` on the way out and the link is unrecoverable after.
 *
 * A fourth was missing altogether until 2026-11-15: **the paid subscription is
 * ended before anything else**, at the request and again at the erasure, and a
 * failure to end it stops both. Otherwise the card of a deleted account keeps
 * being charged, with the row that linked the two gone.
 *
 * The DB is mocked, so this proves the code *issues* the right operations in
 * the right order. It cannot prove Postgres cascades as declared.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Every write the module issues, in order. */
type Op = {
	kind: 'update' | 'delete' | 'insert';
	table: string;
	values?: Record<string, unknown>;
	where?: unknown;
};
const ops: Op[] = [];
/** Non-write calls whose ordering matters. */
const marks: string[] = [];

vi.mock('#lib/server/device-shares.ts', () => ({ unpinTasksFromDevice: vi.fn() }));
vi.mock('drizzle-orm', () => ({
	eq: (a: unknown, b: unknown) => ({ op: 'eq', a, b }),
	and: (...a: unknown[]) => ({ op: 'and', a }),
	or: (...a: unknown[]) => ({ op: 'or', a }),
	isNotNull: (a: unknown) => ({ op: 'isNotNull', a }),
	lte: (a: unknown, b: unknown) => ({ op: 'lte', a, b }),
	sql: Object.assign(() => ({ op: 'sql' }), { raw: () => ({ op: 'raw' }) })
}));

vi.mock('#lib/server/db/schema.ts', () => {
	const names = [
		'account_deletions',
		'api_keys',
		'billing_customers',
		'contacts',
		'credential_shares',
		'credit_purchases',
		'demo_links',
		'device_shares',
		'feedback_replies',
		'import_logs',
		'mcp_keys',
		'mcp_oauth_codes',
		'notifications',
		'profiles',
		'purchase_withdrawals',
		'search_form_probe_runs',
		'search_tasks',
		'sent_emails',
		'sessions',
		'subscriptions',
		'user_feedback',
		'user_feedback_subscribers',
		'users'
	];
	const out: Record<string, unknown> = {};
	for (const n of names) {
		// Columns are addressed as `table.col`; a proxy lets any column resolve.
		out[n] = new Proxy(
			{ __table: n },
			{ get: (t, k) => (k === '__table' ? n : `${n}.${String(k)}`) }
		);
	}
	return out;
});

let usersRow: Record<string, unknown> | undefined = {
	id: 'u1',
	email: 'alex.morgan@example.com',
	deletion_requested_at: null
};
let ownedProfiles: { id: number }[] = [{ id: 11 }, { id: 12 }];
let dueUsers: { id: string }[] = [];

vi.mock('#lib/server/db/index.ts', () => {
	return {
		dbDirect: {
			update: (t: { __table: string }) => ({
				set: (v: Record<string, unknown>) => ({
					where: () => {
						ops.push({ kind: 'update', table: t.__table, values: v });
						// Awaitable as it is, or through `.returning()` for the rows.
						return Object.assign(Promise.resolve({ rowCount: 1 }), {
							returning: () => Promise.resolve(t.__table === 'api_keys' ? [{ id: 7 }] : [])
						});
					}
				})
			}),
			delete: (t: { __table: string }) => ({
				where: (w: unknown) => {
					ops.push({ kind: 'delete', table: t.__table, where: w });
					return Object.assign(Promise.resolve({ rowCount: 1 }), {
						returning: () =>
							Promise.resolve(t.__table === 'device_shares' ? [{ apiKeyId: 12 }] : [])
					});
				}
			}),
			insert: (t: { __table: string }) => ({
				values: (v: Record<string, unknown>) => ({
					onConflictDoNothing: () => {
						ops.push({ kind: 'insert', table: t.__table, values: v });
						return Promise.resolve({ rowCount: 1 });
					}
				})
			}),
			query: {
				users: {
					findFirst: () => Promise.resolve(usersRow),
					findMany: () => Promise.resolve(dueUsers)
				},
				profiles: { findMany: () => Promise.resolve(ownedProfiles) }
			}
		}
	};
});

let cancelFails = false;
let forgetFails = false;
vi.mock('#lib/server/billing/subscription.ts', () => ({
	cancelSubscriptionsForAccount: (userId: string) => {
		marks.push(`cancelSubscriptions:${userId}`);
		return cancelFails
			? Promise.reject(new Error('stripe is down'))
			: Promise.resolve({ canceled: 1 });
	},
	forgetBillingCustomers: (userId: string, ref: string) => {
		// With how many writes had been issued, to place it among them.
		marks.push(`forgetCustomers:${userId}:${ref}:${ops.length}`);
		return forgetFails
			? Promise.reject(new Error('stripe is down'))
			: Promise.resolve({ forgotten: 1 });
	}
}));

const disconnectDevice = vi.hoisted(() => vi.fn());
const endDeviceUse = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/tunnel-control.ts', () => ({ disconnectDevice }));
vi.mock('#lib/server/device-use.ts', () => ({ endDeviceUse }));

vi.mock('#lib/server/admin-access/log.ts', () => ({
	forgetAccountInAccessLog: (userId: string, ref: string) => {
		// With whether the user row had gone yet: it has to run before.
		const userGone = ops.some((o) => o.kind === 'delete' && o.table === 'users');
		marks.push(`forgetInAccessLog:${userId}:${ref}:${userGone ? 'after-user' : 'before-user'}`);
		return Promise.resolve();
	}
}));

vi.mock('#lib/server/profile/delete.ts', () => ({
	deleteProfile: (id: number) => {
		marks.push(`deleteProfile:${id}`);
		return Promise.resolve({ profileId: id, reaped: {} });
	}
}));

vi.mock('#lib/server/uploads/reap.ts', () => ({
	collectUserFileRefs: () => {
		marks.push('collect');
		return Promise.resolve(refs);
	},
	reapFileRefs: () => {
		// With whether the user row had gone yet, to place the reap around it.
		const userGone = ops.some((o) => o.kind === 'delete' && o.table === 'users');
		const profilesGone = marks.some((m) => m.startsWith('deleteProfile'));
		marks.push(userGone ? 'reap:after-user' : profilesGone ? 'reap' : 'reap:early');
		return Promise.resolve({
			filesDeleted: 1,
			filesRetained: userGone ? 0 : retainedOnFirstReap,
			blobsUnlinked: 1,
			mediaUnlinked: 1,
			failures: []
		});
	}
}));
/** Files the first reap leaves because something under the user row names them. */
let retainedOnFirstReap = 0;
/** The file references collectUserFileRefs answers with. */
let refs = { fileIds: ['f1'], mediaPaths: ['profiles/a.jpg'] };
/** Whether this process can see the uploads. */
let uploadsThere = true;

vi.mock('#lib/server/uploads/index.ts', () => ({
	requireUploadsReachable: () => {
		marks.push('uploads-check');
		return uploadsThere
			? Promise.resolve()
			: Promise.reject(new Error('uploads/files is not there: refusing to delete'));
	}
}));

const {
	accountRef,
	eraseAccount,
	reapDeletedAccounts,
	requestAccountDeletion,
	SubscriptionCancelError,
	DELETION_GRACE_DAYS
} = await import('../delete');

beforeEach(() => {
	ops.length = 0;
	marks.length = 0;
	cancelFails = false;
	forgetFails = false;
	retainedOnFirstReap = 0;
	refs = { fileIds: ['f1'], mediaPaths: ['profiles/a.jpg'] };
	uploadsThere = true;
	usersRow = {
		id: 'u1',
		email: 'alex.morgan@example.com',
		emailVerified: true,
		deletion_requested_at: new Date('2026-07-01T00:00:00Z')
	};
	ownedProfiles = [{ id: 11 }, { id: 12 }];
	dueUsers = [];
});

const tablesTouched = (kind: Op['kind']) => ops.filter((o) => o.kind === kind).map((o) => o.table);
const indexOfOp = (kind: Op['kind'], table: string) =>
	ops.findIndex((o) => o.kind === kind && o.table === table);

describe('requestAccountDeletion', () => {
	it('ends the subscription before it revokes anything', async () => {
		await requestAccountDeletion('u1');
		expect(marks).toEqual(['cancelSubscriptions:u1']);
		expect(ops[0]).toMatchObject({ kind: 'update', table: 'users' });
	});

	it('changes nothing when the subscription cannot be ended', async () => {
		cancelFails = true;
		await expect(requestAccountDeletion('u1')).rejects.toBeInstanceOf(SubscriptionCancelError);
		expect(ops).toEqual([]);
	});
});

describe('eraseAccount', () => {
	it('ends the subscription before any write', async () => {
		await eraseAccount('u1');
		expect(marks.indexOf('cancelSubscriptions:u1')).toBeGreaterThan(-1);
		expect(marks.indexOf('cancelSubscriptions:u1')).toBeLessThan(marks.indexOf('deleteProfile:11'));
	});

	it('erases nothing when the subscription cannot be ended', async () => {
		cancelFails = true;
		await expect(eraseAccount('u1')).rejects.toThrow(/stripe is down/);
		expect(ops).toEqual([]);
		expect(marks).not.toContain('deleteProfile:11');
	});

	it('erases nothing when it cannot see the uploads', async () => {
		// Every reap would delete the rows and keep the files, and say it worked.
		uploadsThere = false;
		await expect(eraseAccount('u1')).rejects.toThrow(/refusing to delete/);
		expect(ops).toEqual([]);
		expect(marks).toEqual(['collect', 'uploads-check']);
	});

	it('does not ask for the uploads when the account has no files', async () => {
		// An instance that never stored a file has no uploads/files to find.
		refs = { fileIds: [], mediaPaths: [] };
		uploadsThere = false;
		await eraseAccount('u1');
		expect(marks).not.toContain('uploads-check');
		expect(tablesTouched('delete')).toContain('users');
	});

	it('reads the file references before deleting anything', async () => {
		await eraseAccount('u1');
		// `collect` is the first thing that happens; every write follows it.
		expect(marks[0]).toBe('collect');
	});

	it('clears the seven tables that carry a user_id with no foreign key', async () => {
		await eraseAccount('u1');
		const deleted = tablesTouched('delete');
		// These do not cascade. If this list ever shrinks, rows survive erasure.
		expect(deleted).toEqual(
			expect.arrayContaining([
				'import_logs',
				'notifications',
				'sent_emails',
				'user_feedback',
				// What the account wrote on someone else's ticket: the ticket's own
				// cascade does not reach these.
				'feedback_replies',
				'user_feedback_subscribers',
				// The sites it set up, kept past their task to count a day's setups.
				'search_form_probe_runs',
				'users'
			])
		);
	});

	it('takes the id out of the record of admin access, and keeps the record', async () => {
		await eraseAccount('u1');
		// Replaced, not deleted: that an admin opened the account stays on
		// record. Before the user row goes, so a run cut short finds it again.
		expect(marks).toContain(`forgetInAccessLog:u1:${accountRef('u1')}:before-user`);
		expect(tablesTouched('delete')).not.toContain('admin_access_log');
	});

	it('deletes the support mail the account sent, which has no user_id', async () => {
		await eraseAccount('u1');
		const feedbackDeletes = ops.filter((o) => o.kind === 'delete' && o.table === 'user_feedback');
		// One for the feedback written in the app, one for mail from its address.
		expect(feedbackDeletes).toHaveLength(2);
		expect(JSON.stringify(feedbackDeletes[1].where)).toContain('"op":"or"');
	});

	it('takes the person out of the payment customer before any row is written', async () => {
		await eraseAccount('u1');
		expect(marks).toContain(`forgetCustomers:u1:${accountRef('u1')}:0`);
		expect(marks.indexOf('cancelSubscriptions:u1')).toBeLessThan(
			marks.findIndex((m) => m.startsWith('forgetCustomers'))
		);
	});

	it('erases nothing when the payment customer cannot be emptied', async () => {
		forgetFails = true;
		await expect(eraseAccount('u1')).rejects.toThrow(/stripe is down/);
		expect(ops).toHaveLength(0);
		expect(marks).not.toContain('deleteProfile:11');
	});

	it('deletes the user row last, so a run cut short can be run again', async () => {
		await eraseAccount('u1');
		expect(ops.at(-1)).toMatchObject({ kind: 'delete', table: 'users' });
		// The files are reaped and the erasure recorded while the row that the
		// daily sweep looks for is still there.
		expect(marks).toContain('reap');
		expect(marks).not.toContain('reap:after-user');
		expect(indexOfOp('insert', 'account_deletions')).toBeLessThan(indexOfOp('delete', 'users'));
	});

	it('reaps what only the account named as soon as those rows are gone', async () => {
		await eraseAccount('u1');
		// Straight after the last of the six tables, before the first profile:
		// a restart in between would leave those files with no row to find them.
		const early = marks.indexOf('reap:early');
		expect(early).toBeGreaterThan(marks.indexOf('collect'));
		expect(early).toBeLessThan(marks.indexOf('deleteProfile:11'));
		expect(indexOfOp('delete', 'user_feedback_subscribers')).toBeGreaterThanOrEqual(0);
	});

	it('reaps once more for a file something under the user row still named', async () => {
		retainedOnFirstReap = 1;
		const result = await eraseAccount('u1');
		expect(marks.filter((m) => m.startsWith('reap'))).toEqual([
			'reap:early',
			'reap',
			'reap:after-user'
		]);
		expect(result.filesDeleted).toBe(3);
	});

	it('stamps the billing carve-out before the user row goes', async () => {
		await eraseAccount('u1');
		const ref = accountRef('u1');
		for (const t of ['billing_customers', 'subscriptions', 'credit_purchases']) {
			const i = indexOfOp('update', t);
			expect(i, `${t} was never stamped`).toBeGreaterThanOrEqual(0);
			expect(ops[i].values).toEqual({ deleted_account_ref: ref });
			// After the delete, `user_id` is null and the row can never be linked.
			expect(i).toBeLessThan(indexOfOp('delete', 'users'));
		}
	});

	it('keeps a withdrawal without the name and address in it', async () => {
		await eraseAccount('u1');
		const i = indexOfOp('update', 'purchase_withdrawals');
		expect(i, 'purchase_withdrawals was never stamped').toBeGreaterThanOrEqual(0);
		expect(ops[i].values).toEqual({
			deleted_account_ref: accountRef('u1'),
			name: null,
			email: null
		});
		expect(i).toBeLessThan(indexOfOp('delete', 'users'));
	});

	it('deletes every profile through the path that also unlinks files', async () => {
		await eraseAccount('u1');
		expect(marks).toContain('deleteProfile:11');
		expect(marks).toContain('deleteProfile:12');
		// ...and does so before the user row, so the profiles are still findable.
		expect(marks.indexOf('deleteProfile:11')).toBeLessThan(marks.indexOf('reap'));
	});

	it('reaps files after the rows are gone, not before', async () => {
		await eraseAccount('u1');
		expect(marks.indexOf('reap')).toBeGreaterThan(marks.indexOf('collect'));
	});

	it('records the erasure without recording who it was', async () => {
		await eraseAccount('u1', { by: 'admin' });
		const audit = ops.find((o) => o.kind === 'insert' && o.table === 'account_deletions');
		expect(audit).toBeDefined();
		const values = audit!.values as Record<string, unknown>;
		expect(values.account_ref).toBe(accountRef('u1'));
		expect(values.requested_by).toBe('admin');
		expect(values.profiles_deleted).toBe(2);
		// The whole point: nothing in the audit row can name the person.
		const serialised = JSON.stringify(values);
		expect(serialised).not.toContain('u1');
		expect(serialised).not.toMatch(/@/);
	});

	it('refuses an id that does not exist rather than writing a half-erasure', async () => {
		usersRow = undefined;
		await expect(eraseAccount('nope')).rejects.toThrow(/No such user/);
		expect(ops).toHaveLength(0);
	});
});

describe('accountRef', () => {
	it('is stable, hex, and not the user id', () => {
		expect(accountRef('u1')).toBe(accountRef('u1'));
		expect(accountRef('u1')).toMatch(/^[0-9a-f]{64}$/);
		expect(accountRef('u1')).not.toContain('u1');
		expect(accountRef('u1')).not.toBe(accountRef('u2'));
	});
});

describe('reapDeletedAccounts', () => {
	it('does nothing when no account is past its grace window', async () => {
		dueUsers = [];
		const r = await reapDeletedAccounts();
		expect(r).toEqual({ due: 0, erased: 0, failed: [] });
		expect(ops).toHaveLength(0);
	});

	it('erases each account that is due', async () => {
		dueUsers = [{ id: 'u1' }];
		const r = await reapDeletedAccounts();
		expect(r.due).toBe(1);
		expect(r.erased).toBe(1);
	});

	it('defaults to the documented grace window', () => {
		expect(DELETION_GRACE_DAYS).toBe(30);
	});
});
