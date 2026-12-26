/**
 * Answers to application questions.
 */
import { db } from '#lib/server/db/index.ts';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { application_questions, applications } from '#lib/server/db/schema.ts';
import { QUESTION_VERSIONS } from '#lib/server/ai-chat/entity-versions.ts';
import { QUESTION_ORDER } from '#lib/server/texts/text-order.ts';
import { type CreatableKindDef, shorten, QUESTION_MAX } from './types';

const NEWEST_QUESTIONS = [desc(application_questions.id)];

/**
 * The questions a limited list of one application holds: the newest ones. The
 * page's order runs oldest first, so limiting that would leave out the question
 * that was just added.
 */
const newestOn = (applicationId: number, limit: number) =>
	db
		.select({ id: application_questions.id })
		.from(application_questions)
		.where(eq(application_questions.application_id, applicationId))
		.orderBy(...NEWEST_QUESTIONS)
		.limit(limit);

export const questionKind: CreatableKindDef = {
	kind: 'question',
	noun: 'answer',
	collection: { name: 'Applications', path: '/applications' },
	versions: QUESTION_VERSIONS,
	list: async (profileId, opts) => {
		const rows = await db
			.select({
				id: application_questions.id,
				question: application_questions.question,
				answer: application_questions.answer,
				application_id: application_questions.application_id
			})
			.from(application_questions)
			.innerJoin(applications, eq(application_questions.application_id, applications.id))
			.where(
				opts.applicationId
					? and(
							eq(applications.profile_id, profileId),
							eq(applications.id, opts.applicationId),
							inArray(application_questions.id, newestOn(opts.applicationId, opts.limit))
						)
					: eq(applications.profile_id, profileId)
			)
			.orderBy(...(opts.applicationId ? QUESTION_ORDER : NEWEST_QUESTIONS))
			.limit(opts.limit);

		return rows.map((row) => ({
			id: row.id,
			label: shorten(row.question),
			applicationId: row.application_id,
			committed: row.answer,
			prompt: row.question,
			marks: true,
			path: `/applications/${row.application_id}/texts/questions/${row.id}`
		}));
	},
	read: async (id, profileId) => {
		const row = await db.query.application_questions.findFirst({
			where: eq(application_questions.id, id),
			columns: { id: true, question: true, answer: true, application_id: true },
			with: { application: { columns: { id: true, profile_id: true } } }
		});
		if (!row || row.application?.profile_id !== profileId) return null;
		return {
			id: row.id,
			label: shorten(row.question),
			applicationId: row.application_id,
			committed: row.answer,
			prompt: row.question,
			marks: true,
			path: `/applications/${row.application_id}/texts/questions/${row.id}`
		};
	},
	/**
	 * The question, with no answer under it yet.
	 *
	 * The columns the texts page's own Add Question writes, less the answer. No
	 * `sort`, so it goes in date order, at the bottom, where that button puts one
	 * (see $lib/texts/text-order.ts). The wording is stored as it arrived, trimmed and
	 * nothing more: a question with its parts on separate lines keeps them, since
	 * the answer will be judged against exactly this.
	 */
	create: {
		owner: 'application',
		noun: 'question',
		field: 'question_asked',
		decides: 'prompt',
		maxLength: QUESTION_MAX,
		insert: async (applicationId, question) => {
			const [row] = await db
				.insert(application_questions)
				.values({
					application_id: applicationId,
					question,
					answer: null,
					date_created: new Date()
				})
				.returning({ id: application_questions.id, question: application_questions.question });

			return {
				id: row.id,
				label: shorten(row.question),
				applicationId,
				committed: null,
				prompt: row.question,
				path: `/applications/${applicationId}/texts/questions/${row.id}`
			};
		},

		remove: async (id, applicationId) => {
			await db
				.delete(application_questions)
				.where(
					and(
						eq(application_questions.id, id),
						eq(application_questions.application_id, applicationId)
					)
				);
		}
	},

	setText: async (id, _profileId, content) => {
		await db
			.update(application_questions)
			.set({ answer: content, date_updated: new Date() })
			.where(eq(application_questions.id, id));
	}
};
