/**
 * Relations of applications, the people on them, their activity and their texts.
 */
import { relations } from 'drizzle-orm/relations';
import {
	ai_chats,
	application_letters,
	application_media,
	application_people,
	application_questions,
	application_records,
	application_status_log,
	applications,
	people,
	contacts,
	files,
	inbound_emails,
	job_statuses,
	jobs,
	letter_versions,
	media_renditions,
	profiles,
	question_versions,
	search_task_runs,
	users,
	verification_email_addresses
} from '../schema';

export const applicationsRelations = relations(applications, ({ one, many }) => ({
	file: one(files, {
		fields: [applications.cv_file_sent_id],
		references: [files.id]
	}),
	job: one(jobs, {
		fields: [applications.job_id],
		references: [jobs.id]
	}),
	profile: one(profiles, {
		fields: [applications.profile_id],
		references: [profiles.id]
	}),
	application_letters: many(application_letters),
	application_questions: many(application_questions),
	application_status_logs: many(application_status_log),
	application_records: many(application_records),
	application_media: many(application_media),
	application_people: many(application_people)
}));

export const peopleRelations = relations(people, ({ one, many }) => ({
	profile: one(profiles, {
		fields: [people.profile_id],
		references: [profiles.id]
	}),
	application_people: many(application_people)
}));

export const application_peopleRelations = relations(application_people, ({ one }) => ({
	application: one(applications, {
		fields: [application_people.application_id],
		references: [applications.id]
	}),
	person: one(people, {
		fields: [application_people.person_id],
		references: [people.id]
	})
}));

export const application_mediaRelations = relations(application_media, ({ one }) => ({
	application: one(applications, {
		fields: [application_media.application_id],
		references: [applications.id]
	}),
	rendition: one(media_renditions, {
		fields: [application_media.rendition_id],
		references: [media_renditions.id]
	})
}));

export const job_statusesRelations = relations(job_statuses, ({ one }) => ({
	job: one(jobs, {
		fields: [job_statuses.job_id],
		references: [jobs.id]
	}),
	profile: one(profiles, {
		fields: [job_statuses.profile_id],
		references: [profiles.id]
	})
}));

export const application_lettersRelations = relations(application_letters, ({ one, many }) => ({
	ai_chat: one(ai_chats, {
		fields: [application_letters.ai_chat_id],
		references: [ai_chats.id]
	}),
	application: one(applications, {
		fields: [application_letters.application_id],
		references: [applications.id]
	}),
	letter_versions: many(letter_versions)
}));

export const application_questionsRelations = relations(application_questions, ({ one, many }) => ({
	ai_chat: one(ai_chats, {
		fields: [application_questions.ai_chat_id],
		references: [ai_chats.id]
	}),
	application: one(applications, {
		fields: [application_questions.application_id],
		references: [applications.id]
	}),
	question_versions: many(question_versions)
}));

export const question_versionsRelations = relations(question_versions, ({ one }) => ({
	ai_chat: one(ai_chats, {
		fields: [question_versions.ai_chat],
		references: [ai_chats.id]
	}),
	application_question: one(application_questions, {
		fields: [question_versions.question],
		references: [application_questions.id]
	})
}));

export const application_status_logRelations = relations(
	application_status_log,
	({ one, many }) => ({
		application: one(applications, {
			fields: [application_status_log.application],
			references: [applications.id]
		}),
		application_records: many(application_records)
	})
);

export const application_recordsRelations = relations(application_records, ({ one }) => ({
	application: one(applications, {
		fields: [application_records.application_id],
		references: [applications.id]
	}),
	status_log_entry: one(application_status_log, {
		fields: [application_records.status_log],
		references: [application_status_log.id]
	}),
	file: one(files, {
		fields: [application_records.file_id],
		references: [files.id]
	})
}));

export const letter_versionsRelations = relations(letter_versions, ({ one }) => ({
	ai_chat: one(ai_chats, {
		fields: [letter_versions.ai_chat],
		references: [ai_chats.id]
	}),
	application_letter: one(application_letters, {
		fields: [letter_versions.letter],
		references: [application_letters.id]
	})
}));

export const inbound_emailsRelations = relations(inbound_emails, ({ one }) => ({
	verification_email_address: one(verification_email_addresses, {
		fields: [inbound_emails.verification_address_id],
		references: [verification_email_addresses.id]
	}),
	search_task_run: one(search_task_runs, {
		fields: [inbound_emails.run_id],
		references: [search_task_runs.id]
	})
}));

export const contactsRelations = relations(contacts, ({ one }) => ({
	user_recipient_id: one(users, {
		fields: [contacts.recipient_id],
		references: [users.id],
		relationName: 'contacts_recipient_id_users_id'
	}),
	user_requester_id: one(users, {
		fields: [contacts.requester_id],
		references: [users.id],
		relationName: 'contacts_requester_id_users_id'
	})
}));
