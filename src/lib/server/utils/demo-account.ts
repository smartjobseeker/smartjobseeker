/**
 * What a demo account may not do with an import. On its own, away from the route
 * helpers, because the import task rules are also reached by the worker, which
 * has no signed-in user to type.
 */

export const DEMO_ADDRESS_REFUSED =
	"A demo can't use a site or a web address of its own. Pick a site from the list.";

/**
 * Whoever accepts a device may get their imports run on it, with their searches
 * and sign-ins, and nobody knows who holds a demo link.
 */
export const DEMO_SHARE_REFUSED = "A demo can't share a device.";

/**
 * Whether this is a demo account, which may not say what address an import
 * opens: a browser on somebody else's device goes there, signed in as its
 * owner, and the demo watches. Checking the host would not help, since the job
 * sites are where the owner is signed in. So a demo keeps the addresses it was
 * given and the ones of the published sites, and everything that stores one
 * asks this.
 */
export function isDemoAccount(user: object): boolean {
	return !!(user as { is_demo?: boolean | null }).is_demo;
}
