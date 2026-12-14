/**
 * Two-step sign-in: the rule that an admin or staff flag counts only with it,
 * and the pieces around better-auth's plugin that are ours.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ops: { kind: string; table: string; values?: unknown }[] = [];
let twoFactorRows = 1;
let flaggedRows = 1;

vi.mock('#lib/server/db/schema.ts', () => ({
	sessions: { _: 'sessions', userId: 'sessions.userId' },
	two_factors: { _: 'two_factors', userId: 'two_factors.userId' },
	users: { _: 'users', id: 'users.id', twoFactorEnabled: 'users.twoFactorEnabled' }
}));
vi.mock('drizzle-orm', () => ({
	and: (...c: unknown[]) => ({ and: c }),
	eq: (c: unknown, v: unknown) => ({ col: c, value: v })
}));
vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: {
		delete: (table: { _: string }) => ({
			where: () => {
				ops.push({ kind: 'delete', table: table._ });
				return Promise.resolve({ rowCount: table._ === 'two_factors' ? twoFactorRows : 3 });
			}
		}),
		update: (table: { _: string }) => ({
			set: (values: unknown) => ({
				where: () => {
					ops.push({ kind: 'update', table: table._, values });
					return Promise.resolve({ rowCount: flaggedRows });
				}
			})
		})
	}
}));

import {
	resetSecondFactor,
	rightsNeedSecondFactor,
	secondFactorChangeOn,
	secondFactorNotice,
	withoutTrustDevice,
	withoutUnprotectedRights
} from '../second-factor';

beforeEach(() => {
	ops.length = 0;
	twoFactorRows = 1;
	flaggedRows = 1;
});

describe('rightsNeedSecondFactor', () => {
	it('holds the rule unless it is switched off by name', () => {
		expect(rightsNeedSecondFactor(undefined)).toBe(true);
		expect(rightsNeedSecondFactor('')).toBe(true);
		expect(rightsNeedSecondFactor('required')).toBe(true);
		expect(rightsNeedSecondFactor('off')).toBe(false);
		expect(rightsNeedSecondFactor(' OFF ')).toBe(false);
	});

	it.each(['of', 'false', '0', 'no', 'disabled'])(
		'does not take %j for off: a typo keeps the rule',
		(raw) => {
			expect(rightsNeedSecondFactor(raw)).toBe(true);
		}
	);
});

describe('withoutUnprotectedRights', () => {
	const admin = { id: 'a', is_admin: true, is_staff: false, twoFactorEnabled: false };

	it('takes the flags off an admin without two-step sign-in, and says so', () => {
		const { user, withheld } = withoutUnprotectedRights(admin, true);
		expect(user).toEqual({ id: 'a', is_admin: false, is_staff: false, twoFactorEnabled: false });
		expect(withheld).toBe(true);
		// A copy: the session's own object is not what gets changed.
		expect(admin.is_admin).toBe(true);
	});

	it('takes them off staff the same way', () => {
		const { user, withheld } = withoutUnprotectedRights(
			{ is_admin: false, is_staff: true, twoFactorEnabled: null },
			true
		);
		expect(user.is_staff).toBe(false);
		expect(withheld).toBe(true);
	});

	it('leaves an account with two-step sign-in as it is', () => {
		const protectedAdmin = { ...admin, twoFactorEnabled: true };
		const { user, withheld } = withoutUnprotectedRights(protectedAdmin, true);
		expect(user).toBe(protectedAdmin);
		expect(withheld).toBe(false);
	});

	it('has nothing to withhold from an ordinary account', () => {
		const plain = { id: 'u', is_admin: false, is_staff: false, twoFactorEnabled: false };
		expect(withoutUnprotectedRights(plain, true)).toEqual({ user: plain, withheld: false });
		// A user object that carries none of the three fields at all.
		const bare: { id: string; is_admin?: boolean } = { id: 'u' };
		expect(withoutUnprotectedRights(bare, true).withheld).toBe(false);
	});

	it('leaves the flags alone on an instance that has lifted the rule', () => {
		const { user, withheld } = withoutUnprotectedRights(admin, false);
		expect(user).toBe(admin);
		expect(withheld).toBe(false);
	});
});

describe('withoutTrustDevice', () => {
	it('takes the request to remember the device out of a code check', () => {
		expect(
			withoutTrustDevice({
				path: '/two-factor/verify-totp',
				body: { code: '1', trustDevice: true }
			})
		).toEqual({ code: '1', trustDevice: false });
		expect(
			withoutTrustDevice({
				path: '/two-factor/verify-backup-code',
				body: { code: 'a-b', trustDevice: true }
			})
		).toEqual({ code: 'a-b', trustDevice: false });
	});

	it('leaves a check that asked for nothing alone', () => {
		expect(withoutTrustDevice({ path: '/two-factor/verify-totp', body: { code: '1' } })).toBeNull();
		expect(withoutTrustDevice({ path: '/two-factor/verify-totp', body: null })).toBeNull();
	});

	it('leaves other requests alone', () => {
		expect(withoutTrustDevice({ path: '/sign-in/email', body: { trustDevice: true } })).toBeNull();
		expect(withoutTrustDevice({ body: { trustDevice: true } })).toBeNull();
	});
});

describe('secondFactorChangeOn', () => {
	it('names the two writes that change two-step sign-in', () => {
		expect(secondFactorChangeOn('/two-factor/verify-totp', true)).toBe('on');
		expect(secondFactorChangeOn('/two-factor/disable', false)).toBe('off');
	});

	it('is null for any other write to a user', () => {
		expect(secondFactorChangeOn('/update-user', true)).toBeNull();
		expect(secondFactorChangeOn('/change-email', false)).toBeNull();
		expect(secondFactorChangeOn(undefined, true)).toBeNull();
		// The flag and the path disagree: not one of the two writes.
		expect(secondFactorChangeOn('/two-factor/verify-totp', false)).toBeNull();
		expect(secondFactorChangeOn('/two-factor/disable', true)).toBeNull();
	});
});

describe('secondFactorNotice', () => {
	const user = { id: 'u1', email: 'alex.morgan@example.com' };

	it.each([
		['on', 'Two-step sign-in is now on'],
		['off', 'Two-step sign-in was turned off'],
		['reset', 'Two-step sign-in was reset']
	] as const)('writes the account when it is turned %s', (change, subject) => {
		const mail = secondFactorNotice(user, change);
		expect(mail).toMatchObject({
			to: 'alex.morgan@example.com',
			subject,
			type: 'security_notice',
			userId: 'u1'
		});
		// Says what to do if it was not them, and carries nothing to click.
		expect(mail.html).not.toContain('href=');
	});

	it('escapes the address it prints', () => {
		const mail = secondFactorNotice({ id: 'u1', email: '"<b>x</b>"@example.com' }, 'on');
		expect(mail.html).not.toContain('<b>x</b>');
		expect(mail.html).toContain('&lt;b&gt;x&lt;/b&gt;');
	});
});

describe('resetSecondFactor', () => {
	it('removes the secret, clears the flag and signs the account out', async () => {
		expect(await resetSecondFactor('u1')).toBe(true);
		expect(ops.map((o) => `${o.kind}:${o.table}`)).toEqual([
			'delete:two_factors',
			'update:users',
			'delete:sessions'
		]);
		expect(ops[1].values).toMatchObject({ twoFactorEnabled: false });
	});

	it('counts a secret that was asked for and never confirmed', async () => {
		flaggedRows = 0;
		expect(await resetSecondFactor('u1')).toBe(true);
	});

	it('says so, and signs nobody out, when there was nothing to take off', async () => {
		twoFactorRows = 0;
		flaggedRows = 0;
		expect(await resetSecondFactor('u1')).toBe(false);
		expect(ops.some((o) => o.table === 'sessions')).toBe(false);
	});
});
