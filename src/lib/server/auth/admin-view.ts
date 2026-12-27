/**
 * What an admin may not do while they have an account open as its user.
 *
 * Every request of such a view is written down (admin-access/log.ts). These
 * would go on after it, or somewhere the record does not see: a key works from
 * anywhere, an invite opens the device to whoever has the link, and the live
 * view is the person's own browser with what they are signed in to. A deletion
 * would stand as the person's own wish (SEC-028). They do these themselves.
 */
import { isRead } from './gated-path.ts';

/** Route ids without their groups, as `gatedPath` gives them; what is below each counts too. */
const THEIRS_TO_DO = [
	'/api/api-keys',
	'/api/device-shares',
	'/api/tunnel',
	'/data/connected-apps',
	'/data/delete'
];

export const ADMIN_VIEW_REFUSAL =
	'Not while you have their account open: only they can do this themselves.';

/** Whether this request is refused during an admin's view of an account. */
export function refusedInAdminView(gated: string, method: string): boolean {
	return (
		!isRead(method) &&
		THEIRS_TO_DO.some((route) => gated === route || gated.startsWith(`${route}/`))
	);
}
