/**
 * Relations of feedback.
 */
import { relations } from 'drizzle-orm/relations';
import {
	feedback_replies,
	files,
	user_feedback,
	user_feedback_files,
	user_feedback_subscribers
} from '../schema';

export const user_feedback_filesRelations = relations(user_feedback_files, ({ one }) => ({
	user_feedback: one(user_feedback, {
		fields: [user_feedback_files.user_feedback_id],
		references: [user_feedback.id]
	}),
	file: one(files, {
		fields: [user_feedback_files.file_id],
		references: [files.id]
	})
}));

export const user_feedbackRelations = relations(user_feedback, ({ one, many }) => ({
	user_feedback_files: many(user_feedback_files),
	user_feedback: one(user_feedback, {
		fields: [user_feedback.merged_into_id],
		references: [user_feedback.id],
		relationName: 'user_feedback_merged_into_id_user_feedback_id'
	}),
	user_feedbacks: many(user_feedback, {
		relationName: 'user_feedback_merged_into_id_user_feedback_id'
	}),
	feedback_replies: many(feedback_replies),
	user_feedback_subscribers: many(user_feedback_subscribers)
}));

export const feedback_repliesRelations = relations(feedback_replies, ({ one }) => ({
	user_feedback: one(user_feedback, {
		fields: [feedback_replies.feedback_id],
		references: [user_feedback.id]
	})
}));

export const user_feedback_subscribersRelations = relations(
	user_feedback_subscribers,
	({ one }) => ({
		user_feedback: one(user_feedback, {
			fields: [user_feedback_subscribers.feedback_id],
			references: [user_feedback.id]
		})
	})
);
