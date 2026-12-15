import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq, and, isNull, count, desc, inArray } from 'drizzle-orm';
import { notifications, profiles } from '#lib/server/db/schema.ts';

export interface CreateNotification {
	userId: string;
	type: string;
	title: string;
	message?: string;
	link?: string;
}

/**
 * Create a notification for a user.
 */
export async function createNotification(data: CreateNotification) {
	const [result] = await db
		.insert(notifications)
		.values({
			user_id: data.userId,
			type: data.type,
			title: data.title,
			message: data.message || null,
			link: data.link || null
		})
		.returning();
	return result;
}

/**
 * Create notifications for multiple users at once.
 */
export async function createNotifications(notifs: CreateNotification[]) {
	if (notifs.length === 0) return;
	await db.insert(notifications).values(
		notifs.map((n) => ({
			user_id: n.userId,
			type: n.type,
			title: n.title,
			message: n.message || null,
			link: n.link || null
		}))
	);
}

/**
 * Get unread notification count for a user.
 */
export async function getUnreadCount(userId: string): Promise<number> {
	const [{ value }] = await db
		.select({ value: count() })
		.from(notifications)
		.where(and(eq(notifications.user_id, userId), isNull(notifications.read_at)));
	return value;
}

/**
 * Get recent notifications for a user.
 */
export async function getNotifications(userId: string, limit = 20) {
	return db.query.notifications.findMany({
		where: eq(notifications.user_id, userId),
		orderBy: desc(notifications.created_at),
		limit: limit
	});
}

/**
 * Mark a single notification as read.
 */
export async function markAsRead(notificationId: number, userId: string) {
	await db
		.update(notifications)
		.set({ read_at: new Date() })
		.where(and(eq(notifications.id, notificationId), eq(notifications.user_id, userId)));
}

/**
 * Mark read the notifications of one type that lead to these links, for
 * whoever owns the profile.
 *
 * For a notification about something that has since been dealt with: a
 * request the applicant approved or discarded has nothing left to look at, and
 * an unread badge that outlives it is a prompt to go and find nothing.
 */
export async function markReadByLinks(profileId: number, type: string, links: string[]) {
	if (links.length === 0) return;
	await db
		.update(notifications)
		.set({ read_at: new Date() })
		.where(
			and(
				inArray(
					notifications.user_id,
					db.select({ id: profiles.user_id }).from(profiles).where(eq(profiles.id, profileId))
				),
				eq(notifications.type, type),
				inArray(notifications.link, links),
				isNull(notifications.read_at)
			)
		);
}

/**
 * Mark all notifications as read for a user.
 */
export async function markAllAsRead(userId: string) {
	await db
		.update(notifications)
		.set({ read_at: new Date() })
		.where(and(eq(notifications.user_id, userId), isNull(notifications.read_at)));
}
