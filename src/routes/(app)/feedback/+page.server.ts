import type { PageServerLoad } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq, and, or, isNull, inArray, asc, desc } from 'drizzle-orm';
import {
	user_feedback,
	user_feedback_subscribers,
	users as usersTable,
	feedback_replies
} from '#lib/server/db/schema.ts';

export const load: PageServerLoad = async ({ parent }) => {
	const { user } = await parent();

	// Get IDs of tickets the user is subscribed to (from merged tickets)
	const subscriptions = await db.query.user_feedback_subscribers.findMany({
		where: eq(user_feedback_subscribers.user_id, user.id),
		columns: { feedback_id: true }
	});
	const subscribedIds = subscriptions.map((s) => s.feedback_id);

	// Load tickets: owned by user OR subscribed to, excluding merged-away tickets
	const orConditions = [eq(user_feedback.user_id, user.id)];
	if (subscribedIds.length > 0) {
		orConditions.push(inArray(user_feedback.id, subscribedIds));
	}

	// Only what was written in the app. A ticket that came by mail belongs to
	// its sender's address, not to an account (support/tickets.ts).
	const feedback = await db.query.user_feedback.findMany({
		where: and(
			eq(user_feedback.channel, 'app'),
			isNull(user_feedback.merged_into_id),
			or(...orConditions)
		),
		columns: {
			contact_email: false,
			contact_name: false,
			account_user_id: false,
			reply_token: false,
			admin_note: false
		},
		orderBy: desc(user_feedback.date_updated),
		with: {
			feedback_replies: {
				orderBy: asc(feedback_replies.created_at)
			},
			user_feedback_files: {
				with: {
					file: {
						columns: {
							id: true,
							filename_download: true,
							type: true,
							filesize: true
						}
					}
				}
			}
		}
	});

	// The name each reply is signed with, and nothing else about its author. A
	// ticket merged into another is read by everyone who reported it, so a
	// reply here can be another user's or an admin's: the page prints a name,
	// and this used to send that person's email address and account id along
	// with it.
	const replyUserIds = new Set<string>();
	for (const f of feedback) {
		for (const r of f.feedback_replies) {
			if (r.user_id) replyUserIds.add(r.user_id);
		}
	}
	const users =
		replyUserIds.size > 0
			? await db.query.users.findMany({
					where: inArray(usersTable.id, [...replyUserIds]),
					columns: { id: true, name: true }
				})
			: [];
	const names = new Map(users.map((u) => [u.id, u.name]));

	return {
		feedback: feedback.map((f) => ({
			...f,
			feedback_replies: f.feedback_replies.map((r) => ({
				id: r.id,
				feedback_id: r.feedback_id,
				is_admin: r.is_admin,
				message: r.message,
				created_at: r.created_at,
				user: { name: (r.user_id && names.get(r.user_id)) || null }
			}))
		}))
	};
};
