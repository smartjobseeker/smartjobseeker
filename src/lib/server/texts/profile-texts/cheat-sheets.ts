/**
 * Cheat sheets.
 */
import { db } from '#lib/server/db/index.ts';
import { and, desc, eq } from 'drizzle-orm';
import { cheat_sheets } from '#lib/server/db/schema.ts';
import { CHEATSHEET_VERSIONS } from '#lib/server/ai-chat/entity-versions.ts';
import { htmlToMarkdown } from '#lib/utils/html-to-markdown.ts';
import { touchProfile } from '#lib/server/profile/touch-profile.ts';
import { type CreatableKindDef, TITLE_MAX, nextSort } from './types';

const NEWEST_SHEETS = [desc(cheat_sheets.id)];

/** A sheet from the old rich-text editor is HTML; its versions and every reader are Markdown. */
const sheetText = (content: string | null) => htmlToMarkdown(content) || null;

export const cheatSheetKind: CreatableKindDef = {
	kind: 'cheat_sheet',
	noun: 'cheat sheet',
	collection: { name: 'Cheat Sheets', path: '/profile/cheat-sheets' },
	versions: CHEATSHEET_VERSIONS,
	list: async (profileId, opts) => {
		const rows = await db.query.cheat_sheets.findMany({
			where: eq(cheat_sheets.profile_id, profileId),
			columns: { id: true, title: true, content: true },
			orderBy: NEWEST_SHEETS,
			limit: opts.limit
		});
		return rows.map((row) => ({
			id: row.id,
			label: row.title || 'Untitled cheat sheet',
			applicationId: null,
			committed: sheetText(row.content),
			path: `/profile/cheat-sheets/${row.id}`
		}));
	},
	read: async (id, profileId) => {
		const row = await db.query.cheat_sheets.findFirst({
			where: and(eq(cheat_sheets.id, id), eq(cheat_sheets.profile_id, profileId)),
			columns: { id: true, title: true, content: true }
		});
		if (!row) return null;
		return {
			id: row.id,
			label: row.title || 'Untitled cheat sheet',
			applicationId: null,
			committed: sheetText(row.content),
			path: `/profile/cheat-sheets/${row.id}`
		};
	},
	create: {
		owner: 'profile',
		field: 'cheat_sheet_title',
		placement: `Only for a cheat sheet that serves more than one application: general
prep that holds whichever company is asking. A cheat sheet for one
application (an interview, a call or a negotiation with one company, or
anything naming its people, its contract or its role) goes ON that
application instead: add_letter with its application_id and letter_type
cheat_sheet. If the applicant names a company, an application or a meeting
with one, it is that kind.`,
		decides: 'title',
		maxLength: TITLE_MAX,
		examples: ['Freelance vs. permanent', 'Strengths and weaknesses'],
		insert: async (profileId, title) => {
			const [row] = await db
				.insert(cheat_sheets)
				.values({
					title,
					content: null,
					profile_id: profileId,
					sort: await nextSort(cheat_sheets, profileId),
					date_created: new Date()
				})
				.returning({ id: cheat_sheets.id, title: cheat_sheets.title });

			await touchProfile(profileId, { printed: false });

			return {
				id: row.id,
				label: row.title || 'Untitled cheat sheet',
				applicationId: null,
				committed: null,
				path: `/profile/cheat-sheets/${row.id}`
			};
		},

		remove: async (id, profileId) => {
			await db
				.delete(cheat_sheets)
				.where(and(eq(cheat_sheets.id, id), eq(cheat_sheets.profile_id, profileId)));

			await touchProfile(profileId, { printed: false });
		}
	},

	setText: async (id, profileId, content) => {
		await db
			.update(cheat_sheets)
			.set({ content, date_updated: new Date() })
			.where(eq(cheat_sheets.id, id));

		await touchProfile(profileId, { printed: false });
	}
};
