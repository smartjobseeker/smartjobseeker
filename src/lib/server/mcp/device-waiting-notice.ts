/**
 * Telling someone that a device wants to join their account.
 *
 * A device a connected app set up does nothing until its owner confirms it
 * (`device-enrolment.ts`). Both messages say so and point at My Devices. When
 * the owner did not ask for the device, this is how they hear of it, so it
 * goes by mail as well as inside the app.
 */

import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { sendEmail } from '#lib/server/email/index.ts';
import { appLink, escapeHtml, mailHtml } from '#lib/server/email/layout.ts';
import { createNotification } from '#lib/server/notifications.ts';

const DEVICES_PATH = '/jobs/import/devices';

/** The app picks the device's name, so no more of it than a name needs goes in a mail. */
const NAME_SHOWN = 60;

function shown(name: string): string {
	return name.length > NAME_SHOWN ? `${name.slice(0, NAME_SHOWN)}…` : name;
}

/** The mail: which app, which device, and what to do when it was not you. */
export function waitingDeviceMail(
	user: { id: string; email: string },
	names: { device: string; app: string }
) {
	const device = escapeHtml(shown(names.device));
	const app = escapeHtml(shown(names.app));
	return {
		to: user.email,
		subject: 'A new device is waiting for you to confirm it',
		html: mailHtml({
			title: 'Is this device yours?',
			body: `<p>The connected app <strong>${app}</strong> set up a browser device called <strong>${device}</strong> for your job imports. It does nothing until you confirm it.</p>
          <p>If you asked for it, confirm it on <a href="${appLink(DEVICES_PATH)}">My Devices</a>.</p>
          <p>If you did not, delete it there and disconnect the app under <a href="${appLink('/data/connected-apps')}">Connected Apps</a>. A confirmed device can see your searches and be signed in to job sites as you.</p>`
		}),
		type: 'security_notice' as const,
		userId: user.id
	};
}

/** Never throws: the device is waiting either way, and My Devices shows it. */
export async function tellOwnerOfWaitingDevice(
	userId: string,
	names: { device: string; app: string }
): Promise<void> {
	try {
		await createNotification({
			userId,
			type: 'device_waiting',
			title: `${shown(names.device)} is waiting for you to confirm it`,
			message: `Set up by ${shown(names.app)}. It can't run imports before you do.`,
			link: DEVICES_PATH
		});
	} catch (e) {
		console.error('[Device enrolment] no notification for a waiting device', e);
	}
	try {
		const user = await db.query.users.findFirst({
			where: eq(users.id, userId),
			columns: { id: true, email: true }
		});
		if (user?.email) await sendEmail(waitingDeviceMail({ id: user.id, email: user.email }, names));
	} catch (e) {
		console.error('[Device enrolment] no mail for a waiting device', e);
	}
}
