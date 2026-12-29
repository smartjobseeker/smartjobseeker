/**
 * An invite sent to an account that exists, and not used yet (SEC-089). It gives
 * back nothing an admin took away since, and it is for that account only, at the
 * address it was mailed to. The admin's actions and the link's page, against a
 * scratch database; skipped without SJS_POSTGRES_URL_HOST.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { termsVersion } from '#lib/server/legal/texts.ts';
import { describeDb, MIGRATIONS, openScratch, urlFor } from '#lib/test-utils/scratch-db.ts';

const mocks = vi.hoisted(() => ({ signUpEmail: vi.fn() }));

vi.unmock('#lib/server/db/index.ts');
vi.unmock('#lib/tools/get-env.ts');
vi.mock('#lib/server/auth/better-auth.ts', () => ({
	auth: { api: { signUpEmail: mocks.signUpEmail } }
}));
vi.mock('#lib/server/auth/signup-gate.ts', () => ({ countInvitedAddress: async () => undefined }));
vi.mock('#lib/server/email/index.ts', () => ({ sendEmail: async () => undefined }));
vi.mock('#lib/server/account/approve.ts', () => ({ announceApproval: async () => false }));
vi.mock('#lib/server/account/delete.ts', () => ({
	accountRef: vi.fn(),
	cancelAccountDeletion: vi.fn(),
	requestAccountDeletion: vi.fn(),
	revokeAccess: async () => undefined,
	SubscriptionCancelError: class extends Error {}
}));

const SCRATCH = 'sjs_test_invite_existing';
const ADDRESS = 'alex.morgan@example.com';

describeDb('an unused invite to an account that exists', () => {
	let admin: pg.Client;
	let client: pg.Client;
	let account: typeof import('../../../../routes/(app)/admin/users/[id]/+page.server').actions;
	let link: typeof import('../../../../routes/(auth)/signup/invite/+page.server');

	beforeAll(async () => {
		admin = await openScratch(SCRATCH);
		client = new pg.Client({ connectionString: urlFor(SCRATCH) });
		await client.connect();
		await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
		process.env.SJS_POSTGRES_URL_HOST = urlFor(SCRATCH);
		process.env.SJS_POSTGRES_URL_DOCKER = urlFor(SCRATCH);
		process.env.SJS_DATABASE_URL = urlFor(SCRATCH);
		account = (await import('../../../../routes/(app)/admin/users/[id]/+page.server')).actions;
		link = await import('../../../../routes/(auth)/signup/invite/+page.server');
	}, 120_000);

	afterAll(async () => {
		await client?.end();
		await admin?.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
		await admin?.end();
	});

	beforeEach(async () => {
		mocks.signUpEmail.mockReset().mockRejectedValue(new Error('no account is made here'));
		await client.query('DELETE FROM verifications');
		await client.query('DELETE FROM users');
		await client.query(
			`INSERT INTO users (id, email, "emailVerified", is_approved, is_staff, is_admin)
			 VALUES ('user-1', $1, true, true, true, true)`,
			[ADDRESS]
		);
	});

	const form = (fields: Record<string, string>) => {
		const body = new FormData();
		for (const [name, value] of Object.entries(fields)) body.set(name, value);
		return { formData: async () => body };
	};
	const act = (name: 'send_invite' | 'update' | 'unverify_email', fields = {}) =>
		account[name]({
			locals: { user: { id: 'admin-1', is_admin: true } },
			params: { id: 'user-1' },
			request: form(fields)
		} as never);
	const storedInvites = async () =>
		(await client.query<{ value: string }>('SELECT value FROM verifications')).rows.map((r) =>
			JSON.parse(r.value)
		);
	const user = async () =>
		(
			await client.query(
				`SELECT is_approved, is_staff, is_admin, "emailVerified" FROM users WHERE id = 'user-1'`
			)
		).rows[0];
	const open = (token: string) =>
		link.load({
			locals: {},
			url: new URL(`http://localhost/signup/invite?token=${token}`)
		} as never);
	/** What the action answers: a refusal, or the redirect a taken-up invite ends in. */
	const takeUp = async (token: string) => {
		const password = 'correct horse battery';
		try {
			return await link.actions.default({
				request: form({
					token,
					password,
					confirm_password: password,
					accept_terms: termsVersion() ?? ''
				})
			} as never);
		} catch (thrown) {
			return thrown;
		}
	};
	const ALL = { is_approved: 'on', is_staff: 'on', is_admin: 'on' };

	it('is taken up by the account, which keeps what it has', async () => {
		await act('send_invite');
		const [{ token }] = await storedInvites();
		expect(await open(token)).toMatchObject({ valid: true, email: ADDRESS });
		expect(await takeUp(token)).toMatchObject({ status: 302 });
		expect(await user()).toMatchObject({ is_approved: true, is_staff: true, is_admin: true });
		expect(await storedInvites()).toEqual([]);
	});

	it('carries none of the rights the account had when it was sent', async () => {
		await act('send_invite');
		const [invite] = await storedInvites();
		// Taken away by another road than the admin page, which leaves the invite.
		await client.query('UPDATE users SET is_approved = false, is_staff = false, is_admin = false');
		await takeUp(invite.token);
		expect(await user()).toMatchObject({ is_approved: false, is_staff: false, is_admin: false });
	});

	it.each(['is_approved', 'is_staff', 'is_admin'] as const)(
		'is gone once an admin withdraws %s',
		async (flag) => {
			await act('send_invite');
			const { [flag]: _withdrawn, ...left } = ALL;
			await act('update', { email: ADDRESS, ...left });
			expect(await storedInvites()).toEqual([]);
		}
	);

	it('is gone once an admin marks the address unconfirmed', async () => {
		await act('send_invite');
		await act('unverify_email');
		expect(await storedInvites()).toEqual([]);
		expect(await user()).toMatchObject({ emailVerified: false });
	});

	it('is gone once an admin changes the address, and stays through any other save', async () => {
		await act('send_invite');
		await act('update', { email: ADDRESS, name: 'Alex Morgan', ...ALL });
		expect(await storedInvites()).toHaveLength(1);
		await act('update', { email: 'alex@example.org', ...ALL });
		expect(await storedInvites()).toEqual([]);
	});

	it('opens nothing once the account changed its own address', async () => {
		await act('send_invite');
		const [{ token }] = await storedInvites();
		await client.query(`UPDATE users SET email = 'alex@example.org'`);
		expect(await open(token)).toMatchObject({ valid: false });
		expect(await takeUp(token)).toMatchObject({ status: 400 });
		expect(mocks.signUpEmail).not.toHaveBeenCalled();
	});

	it('does not open another account that has the address now', async () => {
		await act('send_invite');
		const [{ token }] = await storedInvites();
		await client.query(`UPDATE users SET email = 'alex@example.org'`);
		await client.query(`INSERT INTO users (id, email) VALUES ('user-2', $1)`, [ADDRESS]);
		expect(await takeUp(token)).toMatchObject({ status: 400 });
		const { rows } = await client.query(`SELECT 1 FROM accounts WHERE "userId" = 'user-2'`);
		expect(rows).toEqual([]);
	});
});
