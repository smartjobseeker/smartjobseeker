/**
 * Telling the admins a ticket wants an answer.
 *
 * Every admin gets an in-app notification, and the operator's alert channels
 * (SJS_ADMIN_EMAIL, the Telegram bot; see `ops/notify.ts`) get a line with a
 * link. Neither carries what the writer said: the message stays in the
 * database, and an alert that quoted it would copy it to wherever alerts go.
 */

import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { appLink } from '#lib/server/email/layout.ts';
import { createNotifications } from '#lib/server/notifications.ts';
import { sendOpsNotice } from '#lib/server/ops/notify.ts';

export type SupportEvent = 'new' | 'reply';

/** At most this many pings an hour leave for the alert channels; the rest are in-app only. */
const PINGS_PER_HOUR = 10;
const pingTimes: number[] = [];

function pingAllowed(now = Date.now()): boolean {
	while (pingTimes.length > 0 && now - pingTimes[0] > 60 * 60 * 1000) pingTimes.shift();
	if (pingTimes.length >= PINGS_PER_HOUR) return false;
	pingTimes.push(now);
	return true;
}

/** For tests. */
export function resetPingLimit(): void {
	pingTimes.length = 0;
}

export function ticketLink(ticketId: number): string {
	return `/admin/feedback?ticket=${ticketId}`;
}

/**
 * Never throws: a ticket is saved before this runs, and a failed ping must
 * not turn a saved message into an error the sender's mail provider retries.
 */
export async function notifySupportTeam(
	ticketId: number,
	event: SupportEvent,
	channel: 'app' | 'email'
): Promise<void> {
	const title =
		event === 'new'
			? `New support ticket #${ticketId}${channel === 'email' ? ' (email)' : ''}`
			: `New reply on ticket #${ticketId}`;
	const link = ticketLink(ticketId);

	try {
		const admins = await db.select({ id: users.id }).from(users).where(eq(users.is_admin, true));
		await createNotifications(
			admins.map((a) => ({ userId: a.id, type: 'support_ticket', title, link }))
		);
	} catch (e) {
		console.error('[support] In-app notification failed:', e);
	}

	if (!pingAllowed()) return;
	try {
		await sendOpsNotice({
			subject: title,
			body: channel === 'email' ? 'It came in by email.' : 'It was written in the app.',
			link: { url: appLink(link), label: 'Open the ticket' }
		});
	} catch (e) {
		console.error('[support] Alert failed:', e);
	}
}
