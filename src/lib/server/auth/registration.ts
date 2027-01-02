/**
 * Whether this environment accepts new registrations.
 *
 * Opening registration used to be a property of the *code*: `(auth)/signup`
 * returned `redirect(302, '/login')`, so the only way to open it anywhere was
 * to ship a release that opened it everywhere. That is a bad shape for the one
 * decision most worth making per-environment and reversing quickly — and
 * `preview` serves `www`, so "deploy it to preview to try it" and "launch it
 * publicly" were the same action.
 *
 * As a flag, the release is safe to deploy anywhere and opening the doors is a
 * config change on one box.
 *
 * **Defaults to closed.** A deploy that forgets to set it turns registration
 * off, which is recoverable; the other default silently opens a signup form to
 * the internet on an environment nobody meant to launch.
 */

import { getEnv } from '#lib/tools/get-env.ts';

export function registrationOpen(): boolean {
	const raw = String(getEnv('SJS_REGISTRATION_OPEN', 'false')).trim().toLowerCase();
	return raw === 'true' || raw === '1' || raw === 'yes';
}

/**
 * Whether an account is approved when its address is confirmed, instead of
 * waiting for an admin. `SJS_REGISTRATION_APPROVAL=auto`; anything else is manual.
 *
 * Asked at that moment (`approvesOnConfirm` in `signup-gate.ts`). Mailed invites
 * and demo accounts set `is_approved` themselves, and an admin can still
 * un-approve or suspend.
 *
 * **Defaults to manual**, for the same reason the flag above defaults to
 * closed: a mistyped value should leave people waiting, not let them in.
 */
export function autoApproveSignups(): boolean {
	const raw = String(getEnv('SJS_REGISTRATION_APPROVAL', 'manual')).trim().toLowerCase();
	return raw === 'auto';
}

const DEFAULT_UNCONFIRMED_DAYS = 14;

/** Days an account is kept without its address confirmed (account/unconfirmed.ts); 0 for always. */
export function unconfirmedAccountDays(): number {
	const days = Number(getEnv('SJS_UNCONFIRMED_ACCOUNT_DAYS', String(DEFAULT_UNCONFIRMED_DAYS)));
	return Number.isInteger(days) && days >= 0 ? days : DEFAULT_UNCONFIRMED_DAYS;
}
