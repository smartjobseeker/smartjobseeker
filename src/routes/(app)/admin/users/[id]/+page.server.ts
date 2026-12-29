import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { and, count, eq, gt } from 'drizzle-orm';
import { dbDirect as db, queryRaw, sql, sqlJoin } from '#lib/server/db/index.ts';
import {
	accounts,
	credit_balances,
	profiles,
	sessions,
	usage_counters,
	users as usersTable,
	verifications
} from '#lib/server/db/schema.ts';
import {
	accountRef,
	cancelAccountDeletion,
	requestAccountDeletion,
	revokeAccess,
	SubscriptionCancelError
} from '#lib/server/account/delete.ts';
import { forgetAccountInAccessLog } from '#lib/server/admin-access/log.ts';
import {
	resetSecondFactor,
	rightsNeedSecondFactor,
	secondFactorNotice
} from '#lib/server/auth/second-factor.ts';
import { announceApproval } from '#lib/server/account/approve.ts';
import { suspendAccount, unsuspendAccount } from '#lib/server/account/suspend.ts';
import { sendEmail } from '#lib/server/email/index.ts';
import {
	cancelSubscriptionsForAccount,
	getActiveSubscription
} from '#lib/server/billing/subscription.ts';
import { getBalance, getRecentTransactions } from '#lib/server/billing/credits.ts';
import { PLAN_LIMITS, type PlanId } from '#lib/server/billing/plans.ts';
import { accountStoredBytes } from '#lib/server/uploads/usage.ts';
import {
	addMonths,
	cancelActiveSubscriptions,
	insertAdminGrant
} from '#lib/server/auth/invite-grants.ts';
import { inviteMail } from '#lib/server/auth/account-emails.ts';
import crypto from 'crypto';
import { adminLoad } from '#lib/server/auth/guards.ts';

/** How long an invite to an account that exists can be taken up. */
const INVITE_DAYS = 7;

/**
 * Drop the unused invite to an address. Its link confirms the address, and an
 * invite made before the account was carries rights as well, so one left behind
 * gives back what an admin takes away (SEC-089). Whatever its capitals: an
 * account can have some in its address from before it was stored without them.
 */
async function dropInvite(conn: Pick<typeof db, 'delete'>, address: string) {
	await conn
		.delete(verifications)
		.where(eq(sql`lower(${verifications.identifier})`, `invite:${address.toLowerCase()}`));
}

export const load: PageServerLoad = adminLoad(async ({ params, parent }) => {
	await parent();

	const user = await db.query.users.findFirst({
		where: eq(usersTable.id, params.id)
	});

	if (!user) {
		redirect(302, '/admin/users');
	}

	const [{ profileCount }] = await db
		.select({ profileCount: count() })
		.from(profiles)
		.where(eq(profiles.user_id, user.id));

	const pendingInvite = await db.query.verifications.findFirst({
		where: and(
			eq(verifications.identifier, `invite:${user.email}`),
			gt(verifications.expiresAt, new Date())
		),
		columns: { id: true }
	});

	const [subscription, creditBalance, recentTransactions, storedBytes] = await Promise.all([
		getActiveSubscription(user.id),
		getBalance(user.id),
		getRecentTransactions(user.id, 10),
		accountStoredBytes(user.id)
	]);

	return {
		targetUser: {
			...user,
			profileCount,
			hasInvite: !!pendingInvite
		},
		subscription,
		creditBalance,
		recentTransactions,
		// What the storage budget measures, so a heavy user shows up here before
		// they show up as a full disk.
		storage: { used: storedBytes, limit: PLAN_LIMITS[subscription.plan].maxStorageBytes },
		planOptions: Object.keys(PLAN_LIMITS) as PlanId[],
		// Whether a flag without two-step sign-in is a flag that does not count.
		rightsNeedSecondFactor: rightsNeedSecondFactor()
	};
});

export const actions: Actions = {
	update: async ({ request, locals, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}

		const formData = await request.formData();
		const name = formData.get('name') as string;
		// Lowercased as better-auth stores it, and as sign-in and an invite look it up.
		const email = ((formData.get('email') as string | null) ?? '').trim().toLowerCase();
		const is_approved = formData.get('is_approved') === 'on';
		const is_staff = formData.get('is_staff') === 'on';
		const is_admin = formData.get('is_admin') === 'on';

		if (!email) {
			return fail(400, { error: 'Email is required' });
		}

		// Prevent admin from removing their own admin flag
		if (params.id === locals.user.id && !is_admin) {
			return fail(400, { error: 'Cannot remove your own admin status' });
		}

		// The row is locked while it is read and written, so two saves at once
		// can't both find the account unapproved and both send its mail.
		const saved = await db.transaction(async (tx) => {
			const [before] = await tx
				.select({
					email: usersTable.email,
					is_approved: usersTable.is_approved,
					is_staff: usersTable.is_staff,
					is_admin: usersTable.is_admin
				})
				.from(usersTable)
				.where(eq(usersTable.id, params.id))
				.for('update');
			if (!before) return null;
			const [user] = await tx
				.update(usersTable)
				.set({
					name: name?.trim() || null,
					email,
					is_approved,
					is_staff,
					is_admin,
					updatedAt: new Date()
				})
				.where(eq(usersTable.id, params.id))
				.returning();
			const withdrawn =
				(before.is_approved && !is_approved) ||
				(before.is_staff && !is_staff) ||
				(before.is_admin && !is_admin);
			if (withdrawn || before.email !== user.email) {
				await dropInvite(tx, before.email);
				await dropInvite(tx, user.email);
			}
			return {
				user,
				approvedNow: is_approved && !before.is_approved,
				unapprovedNow: !is_approved && before.is_approved
			};
		});
		if (!saved) {
			return fail(404, { error: 'User not found' });
		}

		if (saved.unapprovedNow) {
			// The flag is asked for on the next request. What is open now, and what a
			// key reaches, goes the way a suspension ends it (SEC-072).
			try {
				await revokeAccess(saved.user.id, new Date());
			} catch (err) {
				console.error('[admin] Failed to end the access of an unapproved account:', err);
				return {
					success: true,
					warning:
						'The approval is gone, but not everything the account had open could be ended. ' +
						'Suspend the account to try again.'
				};
			}
			return {
				success: true,
				message:
					'Saved. The account is signed out, its device keys and app keys no longer work, ' +
					'and its imports are paused.'
			};
		}

		if (saved.approvedNow) {
			try {
				if (await announceApproval(saved.user)) {
					return { success: true, message: 'Saved, and the activation email is sent.' };
				}
			} catch (err) {
				// The approval stands; only the word of it is missing.
				console.error('[admin] Failed to send the activation email:', err);
				return {
					success: true,
					warning: 'The account is approved, but the activation email could not be sent.'
				};
			}
		}

		return { success: true };
	},

	/**
	 * Mark an address verified by hand.
	 *
	 * `requireEmailVerification` is on, so an account whose verification mail
	 * bounced, went to spam, or predates the requirement cannot sign in at all.
	 * Without this the only remedy is SQL, and the person who needs it is
	 * locked out of the product while you write it.
	 */
	verify_email: async ({ locals, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}
		const res = await db
			.update(usersTable)
			.set({ emailVerified: true, updatedAt: new Date() })
			.where(eq(usersTable.id, params.id));
		if ((res.rowCount ?? 0) === 0) {
			return fail(404, { error: 'User not found' });
		}
		return { success: true, message: 'Email address marked as verified.' };
	},

	unverify_email: async ({ locals, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}
		if (params.id === locals.user.id) {
			return fail(400, { error: 'Cannot unverify your own address' });
		}
		await db.transaction(async (tx) => {
			const [user] = await tx
				.update(usersTable)
				.set({ emailVerified: false, updatedAt: new Date() })
				.where(eq(usersTable.id, params.id))
				.returning({ email: usersTable.email });
			if (user) await dropInvite(tx, user.email);
		});
		return { success: true, message: 'Email address marked as unverified.' };
	},

	/**
	 * Take two-step sign-in off an account whose owner has lost both the
	 * authenticator app and the backup codes, which is the one case nobody can
	 * get out of alone. Signs the account out everywhere and tells its address,
	 * so a reset the owner did not ask for does not pass unseen.
	 *
	 * Not for the admin's own account: that goes through Settings, with the
	 * password. It gives nobody a way in, since the password is still needed,
	 * and an admin whose second step is reset loses the admin pages until it
	 * is on again (auth/second-factor.ts).
	 */
	reset_two_factor: async ({ locals, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}
		if (params.id === locals.user.id) {
			return fail(400, { error: 'Turn your own off under Settings, with your password' });
		}
		const target = await db.query.users.findFirst({
			where: eq(usersTable.id, params.id),
			columns: { id: true, email: true }
		});
		if (!target) return fail(404, { error: 'User not found' });
		if (!(await resetSecondFactor(target.id))) {
			return fail(400, { error: 'Two-step sign-in is not on for this account' });
		}
		await sendEmail(secondFactorNotice(target, 'reset')).catch((err) =>
			console.error('[admin] Failed to send the two-step reset notice:', err)
		);
		return {
			success: true,
			message: 'Two-step sign-in is off for this account, and it is signed out everywhere.'
		};
	},

	/**
	 * Undo a pending erasure, inside the 30-day window.
	 *
	 * Admin-only because requesting deletion revokes every session — the account
	 * holder cannot reach a cancel button of their own. Credentials revoked by
	 * the request stay revoked; the user re-issues them after signing back in.
	 */
	restore_account: async ({ locals, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}
		const restored = await cancelAccountDeletion(params.id);
		if (!restored) {
			return fail(400, { error: 'No pending deletion for this account' });
		}
		return { success: true, message: 'Deletion cancelled; the account is active again.' };
	},

	/**
	 * Start an erasure on the holder's behalf — an emailed request, or a
	 * support call. Same 30-day window as the self-service path.
	 */
	request_deletion: async ({ locals, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}
		if (params.id === locals.user.id) {
			return fail(400, { error: 'Delete your own account from /data/delete' });
		}
		const target = await db.query.users.findFirst({
			where: eq(usersTable.id, params.id),
			columns: { id: true, deletion_requested_at: true }
		});
		if (!target) return fail(404, { error: 'User not found' });
		if (target.deletion_requested_at) {
			return fail(400, { error: 'Deletion already pending for this account' });
		}
		let scheduledFor: Date;
		try {
			({ scheduledFor } = await requestAccountDeletion(params.id, { by: 'admin' }));
		} catch (err) {
			if (!(err instanceof SubscriptionCancelError)) throw err;
			console.error('[account-delete] subscription cancel failed', err.cause);
			return fail(503, {
				error: 'Could not cancel the Stripe subscription, so nothing was scheduled. Try again.'
			});
		}
		return {
			success: true,
			message: `Deletion scheduled for ${scheduledFor.toISOString().slice(0, 10)}.`
		};
	},

	/**
	 * Shut an account out and keep its data (abuse, a payment dispute, a login
	 * that looks taken over). The reason is shown to the account holder.
	 */
	suspend_account: async ({ request, locals, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}
		if (params.id === locals.user.id) {
			return fail(400, { error: 'You cannot suspend your own account' });
		}
		const reason = String((await request.formData()).get('reason') ?? '');
		if (!(await suspendAccount(params.id, reason))) {
			return fail(400, { error: 'Not found, or already suspended' });
		}
		return { success: true };
	},

	unsuspend_account: async ({ locals, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}
		if (!(await unsuspendAccount(params.id))) {
			return fail(400, { error: 'This account is not suspended' });
		}
		return { success: true };
	},

	set_subscription: async ({ request, locals, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}

		const formData = await request.formData();
		const plan = formData.get('plan') as string;
		const expiresAt = formData.get('expires_at') as string;

		if (!plan || !(plan in PLAN_LIMITS)) {
			return fail(400, { error: 'Invalid plan' });
		}

		const userId = params.id;

		// A plan set here replaces whatever the account has, and that includes a
		// subscription the person pays for. Ended at the payment provider first:
		// marking the row cancelled here and nowhere else left the card being
		// charged for a subscription the app no longer knew about, and the way
		// open to a second one. If the provider cannot be reached nothing is
		// changed, since the override would hide a subscription that still bills.
		try {
			await cancelSubscriptionsForAccount(userId);
		} catch (err) {
			console.error('[admin] ending the paid subscription failed', err);
			return fail(503, {
				error: 'Could not end the paid subscription, so nothing was changed. Try again.'
			});
		}

		if (plan === 'explorer') {
			await cancelActiveSubscriptions(userId);
			return { success: true };
		}

		// An absolute date is right here (unlike the invite form, which stores a
		// duration): the user exists, so there is no mint-to-acceptance gap for
		// the date to drift across. See auth/invite-grants.ts.
		let periodEnd: Date;
		if (expiresAt) {
			periodEnd = new Date(expiresAt);
			if (isNaN(periodEnd.getTime())) {
				return fail(400, { error: 'Invalid expiry date' });
			}
		} else {
			periodEnd = addMonths(new Date(), 1);
		}

		// An explicit plan change replaces whatever is there — unlike the invite
		// path, which leaves an existing subscription alone.
		await cancelActiveSubscriptions(userId);
		await insertAdminGrant(userId, plan, periodEnd);

		return { success: true };
	},

	send_invite: async ({ locals, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}

		const user = await db.query.users.findFirst({
			where: eq(usersTable.id, params.id)
		});
		if (!user) {
			return fail(404, { error: 'User not found' });
		}

		await dropInvite(db, user.email);

		// The account by its id and none of its rights: what it may do is what the
		// account says when the link is taken up, not what it said today (SEC-089).
		const token = crypto.randomUUID();
		const inviteData = JSON.stringify({ token, name: user.name || '', accountId: user.id });

		await db.insert(verifications).values({
			id: crypto.randomUUID(),
			identifier: `invite:${user.email}`,
			value: inviteData,
			expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
			createdAt: new Date()
		});

		try {
			await sendEmail(inviteMail({ to: user.email, token, days: INVITE_DAYS, userId: user.id }));
		} catch (e: unknown) {
			await dropInvite(db, user.email);
			const message = e instanceof Error ? e.message : 'Failed to send email';
			return fail(500, { error: `Invite email failed: ${message}` });
		}

		return { success: true };
	},

	impersonate: async ({ locals, cookies, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}

		const targetUser = await db.query.users.findFirst({
			where: eq(usersTable.id, params.id)
		});
		if (!targetUser) {
			return fail(404, { error: 'User not found' });
		}

		cookies.set('sjs_impersonate', params.id, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			maxAge: 60 * 60
		});

		redirect(302, '/home');
	},

	clear_matches: async ({ locals, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}

		const user = await db.query.users.findFirst({
			where: eq(usersTable.id, params.id)
		});
		if (!user) {
			return fail(404, { error: 'User not found' });
		}

		const userProfiles = await db.query.profiles.findMany({
			where: eq(profiles.user_id, params.id),
			columns: { id: true }
		});

		if (userProfiles.length === 0) {
			return fail(400, { error: 'User has no profiles' });
		}

		const profileIds = userProfiles.map((p) => p.id);

		// Flag rather than delete — see job_matches.rescore_requested_at. The
		// modal already promises a re-score on the next matcher cycle, which is
		// exactly what the flag requests.
		const result = await queryRaw<{ cnt: bigint }>(sql`
      WITH flagged AS (
        UPDATE job_matches
        SET rescore_requested_at = NOW()
        WHERE profile_id IN (${sqlJoin(profileIds)})
        RETURNING id
      )
      SELECT COUNT(*) as cnt FROM flagged
    `);

		return { success: true, clearedCount: Number(result[0]?.cnt ?? 0) };
	},

	// Reset operational throttles (abuse guardrails) for this user. Clears the
	// device rate budget (incl. the per-sharee "shared device 10/day" cap), the
	// device min-run spacing, and the demo per-link run cap — all of which are
	// counted from the user's rows in search_task_runs. No money is involved.
	reset_run_limits: async ({ locals, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}

		const user = await db.query.users.findFirst({
			where: eq(usersTable.id, params.id)
		});
		if (!user) {
			return fail(404, { error: 'User not found' });
		}

		const userProfiles = await db.query.profiles.findMany({
			where: eq(profiles.user_id, params.id),
			columns: { id: true }
		});

		if (userProfiles.length === 0) {
			return fail(400, { error: 'User has no profiles' });
		}

		const profileIds = userProfiles.map((p) => p.id);

		// Cascades to scraper_logs / scraper_log_steps / search_task_run_items.
		const result = await queryRaw<{ cnt: bigint }>(sql`
      WITH deleted AS (
        DELETE FROM search_task_runs
        WHERE search_task_id IN (
          SELECT id FROM search_tasks WHERE profile_id IN (${sqlJoin(profileIds)})
        )
        RETURNING id
      )
      SELECT COUNT(*) as cnt FROM deleted
    `);

		return { success: true, clearedCount: Number(result[0]?.cnt ?? 0) };
	},

	// Reset billing usage for this period. Zeroes the consumption counters but
	// leaves plan allowance and purchased extras intact — i.e. grants the user a
	// fresh quota without removing anything they paid for. This effectively hands
	// out free usage, so it is a deliberate, separate action from run limits.
	reset_billing_usage: async ({ locals, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}

		const user = await db.query.users.findFirst({
			where: eq(usersTable.id, params.id)
		});
		if (!user) {
			return fail(404, { error: 'User not found' });
		}

		// Zero consumption across all periods; keep extra_* (purchased) untouched.
		await db
			.update(usage_counters)
			.set({
				ai_generations: 0,
				ai_followups: 0,
				job_matches: 0,
				scrape_runs: 0,
				pdf_exports: 0,
				resume_parses: 0
			})
			.where(eq(usage_counters.user_id, params.id));

		// Zero credits used; keep the allowance and the purchased-credit wallet untouched.
		await db
			.update(credit_balances)
			.set({ credits_used: 0, credits_carried: 0 })
			.where(eq(credit_balances.user_id, params.id));

		return { success: true };
	},

	delete: async ({ locals, params }) => {
		if (!locals.user?.is_admin) {
			return fail(403, { error: 'Admin access required' });
		}

		if (params.id === locals.user.id) {
			return fail(400, { error: 'Cannot delete your own account' });
		}

		const existing = await db.query.users.findFirst({
			where: eq(usersTable.id, params.id)
		});
		if (!existing) {
			return fail(404, { error: 'User not found' });
		}

		// The record of admin access keeps its rows, this delete's own among
		// them, without the id of an account that no longer exists.
		await forgetAccountInAccessLog(params.id, accountRef(params.id));
		await db.delete(sessions).where(eq(sessions.userId, params.id));
		await db.delete(accounts).where(eq(accounts.userId, params.id));
		await db.delete(usersTable).where(eq(usersTable.id, params.id));

		redirect(302, '/admin/users');
	}
};
