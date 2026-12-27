/**
 * Which device a task runs on, as the applicant reads it before they approve one
 * a connected app made (SEC-065). It may be a contact's: that browser gets their
 * searches and their sign-in on the board, so the card names it, and whose it is.
 */
import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { api_keys, users } from '#lib/server/db/schema.ts';
import { hasDeviceAccess } from '#lib/server/device-shares.ts';
import { getPreferredDevice } from '#lib/server/sjs-browser-status.ts';

export interface RunsOn {
	/** The task is set to this device. Otherwise it is the one a run would take now. */
	pinned: boolean;
	/** Null when none is connected. */
	device: { id: number; name: string; sharedBy: string | null } | null;
}

/** The device set on a task while its owner may use it, else the one connected now, as a run picks it. */
export async function runsOn(apiKeyId: number | null, userId: string): Promise<RunsOn> {
	const set = apiKeyId === null ? null : await usableDevice(apiKeyId, userId);
	if (set) return { pinned: true, device: set };
	const now = await getPreferredDevice(userId);
	return {
		pinned: false,
		device: now && {
			id: now.apiKeyId,
			name: now.apiKeyName,
			sharedBy: now.isShared ? (now.ownerLabel ?? SOMEBODY) : null
		}
	};
}

const SOMEBODY = 'another person';

async function usableDevice(apiKeyId: number, userId: string): Promise<RunsOn['device']> {
	const key = await db.query.api_keys.findFirst({
		where: eq(api_keys.id, apiKeyId),
		columns: { id: true, name: true, user_id: true, revoked: true }
	});
	if (!key || key.revoked || !(await hasDeviceAccess(apiKeyId, userId))) return null;
	if (key.user_id === userId) return { id: key.id, name: key.name, sharedBy: null };
	const owner = await db.query.users.findFirst({
		where: eq(users.id, key.user_id),
		columns: { name: true, email: true }
	});
	return { id: key.id, name: key.name, sharedBy: owner?.name || owner?.email || SOMEBODY };
}

const named = ({ name, sharedBy }: NonNullable<RunsOn['device']>) =>
	sharedBy ? `${name}, shared by ${sharedBy}` : name;

export function runsOnWords({ pinned, device }: RunsOn): string {
	if (pinned && device) return named(device);
	const any = 'Whichever device is connected when it runs, your own first';
	return device ? `${any}. Now that is ${named(device)}` : any;
}
