/**
 * A signup that needs no "confirm your address" mail, because the address was
 * proven another way: an admin's invite was mailed to it, and whoever follows
 * that link has the mailbox (`/signup/invite`).
 *
 * better-auth sends that mail from inside `signUpEmail`, in the background,
 * and has no option for one call. The caller cannot mark the address confirmed
 * first either, since the account does not exist until `signUpEmail` made it.
 * So the caller runs the signup inside `withoutSignupMail`, and the mail hook
 * in `better-auth.ts` asks `signupMailHeld` before sending. The mail's promise
 * starts inside the call, so it carries the flag even though nobody awaits it.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

const held = new AsyncLocalStorage<true>();

export function withoutSignupMail<T>(fn: () => Promise<T>): Promise<T> {
	return held.run(true, fn);
}

export function signupMailHeld(): boolean {
	return held.getStore() === true;
}
