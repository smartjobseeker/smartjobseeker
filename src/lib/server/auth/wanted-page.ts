/**
 * The page a new account was on its way to when it signed up.
 *
 * A signed-in visitor who clicks a link to an app page goes to `/login` with
 * the page in `?redirect=`, and back to it after signing in. A new visitor
 * has a longer road: signup, the confirmation link in their mail, signing in,
 * creating a profile and the "what are you looking for" screen. The query
 * string carries the page as far as the sign-in (the confirmation link's
 * callback holds it), but profile creation starts from a plain redirect and
 * ends on the job list, or on the dashboard when no jobs are on their way.
 *
 * So the signup page also remembers it in a cookie, and the page a new profile
 * lands on offers it once in the "profile created" banner. A cookie rather than
 * a parameter threaded through every onboarding step and form action, because
 * the road can take days (an account may wait for approval) and the cookie only
 * has to say where to go next, which no harm comes of if it is lost.
 */
import type { Cookies } from '@sveltejs/kit';
import { featureTeaserFor, safeRedirectPath } from '#lib/feature-teasers.ts';

const COOKIE = 'sjs_wanted_page';
const MAX_AGE = 60 * 60 * 24 * 14;

export function rememberWantedPage(cookies: Cookies, target: string | null): void {
	const path = safeRedirectPath(target);
	if (!path || path === '/home') return;
	cookies.set(COOKIE, path, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: MAX_AGE });
}

export interface WantedPage {
	href: string;
	/** The teaser's title, or null for a page without one. */
	title: string | null;
}

/** Read the remembered page and forget it: it is offered once. */
export function takeWantedPage(cookies: Cookies): WantedPage | null {
	const path = safeRedirectPath(cookies.get(COOKIE));
	if (cookies.get(COOKIE) !== undefined) cookies.delete(COOKIE, { path: '/' });
	if (!path) return null;
	return { href: path, title: featureTeaserFor(path)?.title ?? null };
}
