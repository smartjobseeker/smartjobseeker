/**
 * Letters and messages of an application.
 */
import { db } from '#lib/server/db/index.ts';
import { and, desc, eq } from 'drizzle-orm';
import { application_letters, application_records, applications } from '#lib/server/db/schema.ts';
import { LETTER_VERSIONS } from '#lib/server/ai-chat/entity-versions.ts';
import { letterHasMarks } from '#lib/texts/text-marks.ts';
import { LETTER_TYPE_LABELS, letterLabel } from '#lib/texts/letter-label.ts';
import { LETTER_ORDER } from '#lib/server/texts/text-order.ts';
import { type CreatableKindDef, TITLE_MAX } from './types';

/* ------------------------------------------------------------------ *
 * The four kinds
 * ------------------------------------------------------------------ */

/*
 * The labels and the title-over-type rule live in `#lib/texts/letter-label.ts`,
 * because the pages that list letters need the same answer this module gives an
 * agent, and they cannot import a module that opens a database connection.
 */

/**
 * The types a letter can be, in the order the page's New menu offers them.
 *
 * Read off the labels above rather than listed a second time: what a person
 * picks from and what an agent may start are the same two values, and a third
 * added to one and not the other is a letter the list has no name for.
 */
const LETTER_TYPE_CHOICES = Object.entries(LETTER_TYPE_LABELS).map(([value, label]) => ({
	value,
	label
}));

/**
 * Two orders, because "the letters" and "the questions" each mean two lists.
 *
 * On one application they mean what the applicant's texts page shows, in its
 * order (LETTER_ORDER and QUESTION_ORDER; see $lib/texts/text-order.ts). Across
 * the whole profile they mean the ones being worked on now, and that order is
 * not one across applications at all: a manual `sort` numbers each
 * application's texts from zero. A page of twenty questions in `sort` order
 * came back holding the oldest on the profile, and a text written a minute ago
 * was not in it.
 *
 * Hoisted: an inline array here becomes a readonly tuple and takes the whole
 * query's inferred return type with it.
 */
const NEWEST_LETTERS = [desc(application_letters.id)];

export const letterKind: CreatableKindDef = {
	kind: 'letter',
	noun: 'letter',
	collection: { name: 'Applications', path: '/applications' },
	versions: LETTER_VERSIONS,
	list: async (profileId, opts) => {
		const rows = await db
			.select({
				id: application_letters.id,
				letter_type: application_letters.letter_type,
				title: application_letters.title,
				content: application_letters.content,
				application_id: application_letters.application_id
			})
			.from(application_letters)
			.innerJoin(applications, eq(application_letters.application_id, applications.id))
			.where(
				opts.applicationId
					? and(eq(applications.profile_id, profileId), eq(applications.id, opts.applicationId))
					: eq(applications.profile_id, profileId)
			)
			.orderBy(...(opts.applicationId ? LETTER_ORDER : NEWEST_LETTERS))
			.limit(opts.limit);

		return rows.map((row) => ({
			id: row.id,
			label: letterLabel(row.letter_type, row.title),
			applicationId: row.application_id,
			committed: row.content,
			marks: letterHasMarks(row.letter_type),
			path: `/applications/${row.application_id}/texts/${row.id}`
		}));
	},
	read: async (id, profileId) => {
		const row = await db.query.application_letters.findFirst({
			where: eq(application_letters.id, id),
			columns: { id: true, letter_type: true, title: true, content: true, application_id: true },
			with: { application: { columns: { id: true, profile_id: true } } }
		});
		if (!row || row.application?.profile_id !== profileId) return null;
		return {
			id: row.id,
			label: letterLabel(row.letter_type, row.title),
			applicationId: row.application_id,
			committed: row.content,
			marks: letterHasMarks(row.letter_type),
			path: `/applications/${row.application_id}/texts/${row.id}`
		};
	},
	/**
	 * The one create whose owner is not the profile: a letter belongs to an
	 * application, so the id it is made under is that application's, and the
	 * capability authorizes it as such.
	 *
	 * The columns are the ones the page's own create writes, so a row started from
	 * here is indistinguishable from one started by the New button. It records no
	 * version: an empty letter has nothing to put in a timeline, and the first
	 * version is the point of the second call.
	 */
	create: {
		owner: 'application',
		field: 'letter_type',
		placement: `A cheat sheet for ONE application is started here, as letter_type
cheat_sheet: prep for an interview, a call or a negotiation with that company,
or anything that names its people, its contract or its role. Not with
add_cheat_sheet, which is for the profile's Cheat Sheets, which serve every
application alike. An email about one application (a reply to a recruiter, a
follow-up after an interview) is started here too, as letter_type email.`,
		decides: 'choice',
		choices: LETTER_TYPE_CHOICES,
		named: { field: 'letter_title', maxLength: TITLE_MAX },
		// An email's reply link (letter-email.ts), so an agent drafting a reply
		// can say which message it answers, the way the editor's "Replying to"
		// does. One kind, so the id is sent alone.
		about: {
			idField: 'reply_to_entry_id',
			kinds: ['activity_entry'],
			where: 'on this application',
			onlyWith: ['email'],
			contract: `- "reply_to_entry_id" is optional, and only for letter_type email: the id of the
  Activity entry the email answers, such as the recruiter's message it replies
  to. The email is then written to answer every question in that entry. Leave it
  out for an email that starts a thread, and for any other letter type.`,
			idSource:
				'"reply_to_entry_id" is an Activity entry\'s id as read_application lists it, the entry_id read_activity_entry takes.',
			options: async (_profileId, applicationId) => {
				const rows = await db.query.application_records.findMany({
					where: eq(application_records.application_id, applicationId),
					columns: { id: true, title: true, event_date: true },
					orderBy: [desc(application_records.event_date), desc(application_records.id)]
				});
				return rows.map((row) => ({
					kind: 'activity_entry',
					id: row.id,
					label: row.event_date ? `${row.event_date} · ${row.title}` : row.title
				}));
			}
		},
		insert: async (applicationId, letterType, title, about) => {
			const named = title?.trim();
			const [row] = await db
				.insert(application_letters)
				.values({
					application_id: applicationId,
					letter_type: letterType,
					title: named || null,
					content: null,
					reply_to_record_id: about?.id ?? null,
					date_created: new Date()
				})
				.returning({
					id: application_letters.id,
					letter_type: application_letters.letter_type,
					title: application_letters.title
				});

			return {
				id: row.id,
				label: letterLabel(row.letter_type, row.title),
				applicationId,
				committed: null,
				path: `/applications/${applicationId}/texts/${row.id}`
			};
		},

		remove: async (id, applicationId) => {
			await db
				.delete(application_letters)
				.where(
					and(eq(application_letters.id, id), eq(application_letters.application_id, applicationId))
				);
		}
	},

	setText: async (id, _profileId, content) => {
		await db
			.update(application_letters)
			.set({ content, date_updated: new Date() })
			.where(eq(application_letters.id, id));
	}
};
