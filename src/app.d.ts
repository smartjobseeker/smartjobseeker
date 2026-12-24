// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { Session, User } from '#lib/server/auth/better-auth.ts';

declare global {
	interface Window {
		umami: object;
		turnstile: {
			render: (container: HTMLElement, options: object) => void;
			reset: (container: HTMLElement) => void;
			remove: (container: HTMLElement) => void;
		};
	}
	namespace App {
		// interface Error {}
		interface Locals {
			user: User | null;
			/** The session record alone: hooks.server.ts splits getSession()'s
			 *  `{ session, user }` across this and `user`. */
			session: Session['session'] | null;
			adminUser: User | null;
			/**
			 * The account has an admin or staff flag that does not count, because
			 * it has no two-step sign-in. `user` then carries neither flag. Set by
			 * the hook; see $lib/server/auth/second-factor.
			 */
			rightsWithheld?: boolean;
			/**
			 * The language a public document renders in, set by its load function.
			 * The page hook writes it onto `<html lang>`, which app.html fixes at "en".
			 */
			documentLocale?: string;
			/**
			 * Whose blog this request reads, set by the blog's layout load for the
			 * page loads under it. Kept here and not in the layout's data, which
			 * is serialised into a public page.
			 */
			blogOwner?: { profileId: number; userId: string | null };
		}
		interface PageData {
			/** The page needs more than the app's usual 1024px (`(app)/+layout.svelte`). */
			wide?: boolean;
		}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
