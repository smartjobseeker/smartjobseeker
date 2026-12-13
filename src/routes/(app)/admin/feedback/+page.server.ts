import type { Actions, PageServerLoad } from './$types';
import { fail } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq, and, inArray, desc, asc, count, ne, sql, type SQL } from 'drizzle-orm';
import {
	user_feedback,
	user_feedback_subscribers,
	feedback_replies,
	users as usersTable
} from '#lib/server/db/schema.ts';
import { deleteFile } from '#lib/server/files.ts';
import { createNotifications } from '#lib/server/notifications.ts';
import { adminActions, adminLoad } from '#lib/server/auth/guards.ts';
import { answerTicket, deliverAnswer } from '#lib/server/support/tickets.ts';

const PER_PAGE = 50;

const STATUSES = ['new', 'reviewed', 'waiting', 'resolved', 'spam'] as const;

export const load: PageServerLoad = adminLoad(async ({ url }) => {
	const statusFilter = url.searchParams.get('status') || '';
	const categoryFilter = url.searchParams.get('category') || '';
	const channelFilter = url.searchParams.get('channel') || '';
	const ticketFilter = parseInt(url.searchParams.get('ticket') || '');
	const page = Math.max(1, parseInt(url.searchParams.get('page') || '1') || 1);

	const conditions: SQL[] = [];
	if (!isNaN(ticketFilter)) {
		conditions.push(eq(user_feedback.id, ticketFilter));
	} else {
		// Spam is out of sight unless asked for.
		if (statusFilter) conditions.push(eq(user_feedback.status, statusFilter));
		else conditions.push(ne(user_feedback.status, 'spam'));
		if (categoryFilter) conditions.push(eq(user_feedback.category, categoryFilter));
		if (channelFilter) conditions.push(eq(user_feedback.channel, channelFilter));
	}
	const whereCondition = and(...conditions);

	const [feedback, [{ total }]] = await Promise.all([
		db.query.user_feedback.findMany({
			where: whereCondition,
			orderBy: desc(sql`coalesce(${user_feedback.last_message_at}, ${user_feedback.date_created})`),
			offset: (page - 1) * PER_PAGE,
			limit: PER_PAGE,
			with: {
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
				},
				feedback_replies: {
					orderBy: asc(feedback_replies.created_at)
				},
				user_feedback_subscribers: {
					columns: { user_id: true }
				},
				user_feedbacks: {
					columns: { id: true, user_id: true }
				}
			}
		}),
		db.select({ total: count() }).from(user_feedback).where(whereCondition)
	]);

	// Names for the people on these tickets: writers, repliers, the accounts
	// mail came from.
	const userIds = new Set<string>();
	for (const f of feedback) {
		if (f.user_id) userIds.add(f.user_id);
		if (f.account_user_id) userIds.add(f.account_user_id);
		for (const r of f.feedback_replies) if (r.user_id) userIds.add(r.user_id);
		for (const m of f.user_feedbacks) if (m.user_id) userIds.add(m.user_id);
	}
	const users =
		userIds.size > 0
			? await db.query.users.findMany({
					where: inArray(usersTable.id, [...userIds]),
					columns: { id: true, name: true, email: true }
				})
			: [];
	const userMap = Object.fromEntries(users.map((u) => [u.id, u]));

	const grouped = await db
		.select({ status: user_feedback.status, channel: user_feedback.channel, n: count() })
		.from(user_feedback)
		.groupBy(user_feedback.status, user_feedback.channel);
	const counts: Record<string, number> = { all: 0, app: 0, email: 0 };
	for (const s of STATUSES) counts[s] = 0;
	for (const g of grouped) {
		counts[g.status] = (counts[g.status] ?? 0) + g.n;
		if (g.status !== 'spam') {
			counts.all += g.n;
			counts[g.channel] = (counts[g.channel] ?? 0) + g.n;
		}
	}

	return {
		feedback: feedback.map((f) => ({
			...f,
			// Never sent to the page: it is the key to adding to the ticket.
			reply_token: undefined,
			user: f.user_id ? userMap[f.user_id] || { name: null, email: f.user_id } : null,
			account: f.account_user_id ? userMap[f.account_user_id] || null : null,
			feedback_replies: f.feedback_replies.map((r) => ({
				...r,
				user: r.user_id
					? userMap[r.user_id] || { name: null, email: r.user_id }
					: { name: null, email: r.from_address }
			})),
			// Named for what they are. Both come from generated relations whose
			// names say only which tables are involved: `user_feedbacks` is the
			// self-join listing the tickets merged INTO this one, which reads as
			// "some feedback" and is the reason the page asked for `merged_from`
			// and got undefined — the merged badge and the subscriber count have
			// never rendered.
			merged_from: f.user_feedbacks,
			subscribers: f.user_feedback_subscribers
		})),
		counts,
		statusFilter,
		categoryFilter,
		channelFilter,
		ticketFilter: isNaN(ticketFilter) ? null : ticketFilter,
		page,
		totalPages: Math.max(1, Math.ceil(total / PER_PAGE))
	};
});

export const actions: Actions = adminActions({
	updateStatus: async ({ request }) => {
		const formData = await request.formData();
		const id = parseInt(formData.get('id') as string);
		const status = formData.get('status') as string;
		if (isNaN(id) || !(STATUSES as readonly string[]).includes(status)) {
			return fail(400, { error: 'Invalid request' });
		}

		await db
			.update(user_feedback)
			.set({ status, date_updated: new Date() })
			.where(eq(user_feedback.id, id));
		return { success: true };
	},

	addNote: async ({ request }) => {
		const formData = await request.formData();
		const id = parseInt(formData.get('id') as string);
		const note = (formData.get('note') as string) || null;
		if (isNaN(id)) return fail(400, { error: 'Invalid request' });

		await db
			.update(user_feedback)
			.set({ admin_note: note, date_updated: new Date() })
			.where(eq(user_feedback.id, id));
		return { success: true };
	},

	reply: async ({ request, locals }) => {
		const formData = await request.formData();
		const id = parseInt(formData.get('id') as string);
		const message = (formData.get('message') as string)?.trim();
		// "Send and resolve" leaves the ticket resolved instead of the default.
		const then = formData.get('then') === 'resolved' ? 'resolved' : undefined;
		if (isNaN(id) || !message) return fail(400, { error: 'Invalid request' });

		const feedbackEntry = await db.query.user_feedback.findFirst({
			where: eq(user_feedback.id, id),
			with: { user_feedback_subscribers: { columns: { user_id: true } } }
		});
		if (!feedbackEntry) return fail(404, { error: 'Not found' });

		// A ticket that came by mail is answered by mail, from the support address.
		if (feedbackEntry.channel === 'email') {
			const result = await answerTicket({
				ticketId: id,
				adminUserId: locals.user!.id,
				message,
				status: then
			});
			if (!result.ok) return fail(400, { error: result.error });
			if (result.emailStatus === 'failed') {
				return fail(502, {
					error: `Saved, but the email was not sent: ${result.error}. Retry it from the thread.`
				});
			}
			return { success: true };
		}

		await db.insert(feedback_replies).values({
			feedback_id: id,
			user_id: locals.user!.id,
			is_admin: true,
			message
		});

		// Auto-set status to reviewed if it was new
		const newStatus = then ?? (feedbackEntry.status === 'new' ? 'reviewed' : undefined);

		await db
			.update(user_feedback)
			.set({
				date_updated: new Date(),
				last_message_at: new Date(),
				...(newStatus ? { status: newStatus } : {})
			})
			.where(eq(user_feedback.id, id));

		// Notify ticket owner + subscribers
		const recipientIds = new Set(
			[
				feedbackEntry.user_id,
				...feedbackEntry.user_feedback_subscribers.map((s) => s.user_id)
			].filter((u): u is string => !!u)
		);
		// Don't notify the admin who replied
		recipientIds.delete(locals.user!.id);
		if (recipientIds.size > 0) {
			const preview = message.length > 80 ? message.slice(0, 80) + '...' : message;
			await createNotifications(
				[...recipientIds].map((userId) => ({
					userId,
					type: 'feedback_reply',
					title: `Reply on feedback #${id}`,
					message: preview,
					link: '/feedback'
				}))
			);
		}

		return { success: true };
	},

	retryEmail: async ({ request }) => {
		const formData = await request.formData();
		const replyId = parseInt(formData.get('replyId') as string);
		if (isNaN(replyId)) return fail(400, { error: 'Invalid request' });

		const result = await deliverAnswer(replyId);
		if (!result.ok) return fail(400, { error: result.error });
		if (result.emailStatus === 'failed') {
			return fail(502, { error: `The email was not sent: ${result.error}` });
		}
		return { success: true };
	},

	merge: async ({ request }) => {
		const formData = await request.formData();
		const sourceId = parseInt(formData.get('sourceId') as string);
		const targetId = parseInt(formData.get('targetId') as string);
		if (isNaN(sourceId) || isNaN(targetId)) return fail(400, { error: 'Invalid request' });
		if (sourceId === targetId) return fail(400, { error: 'Cannot merge a ticket into itself' });

		const [source, target] = await Promise.all([
			db.query.user_feedback.findFirst({
				where: eq(user_feedback.id, sourceId),
				with: { user_feedback_subscribers: true }
			}),
			db.query.user_feedback.findFirst({ where: eq(user_feedback.id, targetId) })
		]);
		if (!source) return fail(404, { error: 'Source ticket not found' });
		if (!target) return fail(404, { error: 'Target ticket not found' });
		if (target.merged_into_id) return fail(400, { error: 'Target ticket is itself merged' });
		// An app ticket's readers would see a mailed ticket's thread, and an
		// email writer's replies would land where only the app shows them.
		if (source.channel !== target.channel) {
			return fail(400, { error: 'Only tickets from the same channel can be merged' });
		}

		// Subscribe source ticket's owner to the target ticket (a mailed ticket
		// has none: its writer's replies follow the merge by its token)
		if (source.user_id) {
			await db
				.insert(user_feedback_subscribers)
				.values({ feedback_id: targetId, user_id: source.user_id })
				.onConflictDoNothing();
		}

		// Move any existing subscribers from source to target
		for (const sub of source.user_feedback_subscribers) {
			await db
				.insert(user_feedback_subscribers)
				.values({ feedback_id: targetId, user_id: sub.user_id })
				.onConflictDoNothing();
		}

		// Mark source as merged
		await db
			.update(user_feedback)
			.set({
				merged_into_id: targetId,
				status: 'resolved',
				date_updated: new Date()
			})
			.where(eq(user_feedback.id, sourceId));

		// Update target's timestamp
		await db
			.update(user_feedback)
			.set({ date_updated: new Date() })
			.where(eq(user_feedback.id, targetId));

		return { success: true };
	},

	delete: async ({ request }) => {
		const formData = await request.formData();
		const id = parseInt(formData.get('id') as string);
		if (isNaN(id)) return fail(400, { error: 'Invalid request' });

		const entry = await db.query.user_feedback.findFirst({
			where: eq(user_feedback.id, id),
			with: { user_feedback_files: true }
		});
		if (!entry) return fail(404, { error: 'Not found' });

		// Delete files
		for (const file of entry.user_feedback_files) {
			await deleteFile(file.file_id).catch(() => {});
		}

		await db.delete(user_feedback).where(eq(user_feedback.id, id));
		return { success: true };
	}
});
