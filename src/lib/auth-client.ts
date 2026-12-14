/**
 * Better Auth Client
 *
 * Client-side auth utilities for Svelte components.
 */

import { createAuthClient } from 'better-auth/svelte';
import { twoFactorClient } from 'better-auth/client/plugins';

/**
 * `twoFactorClient` adds `authClient.twoFactor.*` (turn it on and off, check a
 * code). It is given no page to send a sign-in to: the sign-in form reads
 * `twoFactorRedirect` off the answer and asks for the code itself, so the
 * address the visitor was on its way to is not lost in a reload.
 */
export const authClient = createAuthClient({ plugins: [twoFactorClient()] });
