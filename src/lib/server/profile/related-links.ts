/**
 * Related links: web pages about a role, a role project or a side project that
 * are not the entry's own site (see `related_links` in schema.ts).
 *
 * One module for the three things that touch them: the routes that edit them,
 * the story editor that shows them, and the story prompts that read them.
 */

import { and, asc, eq, max } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { related_links } from '#lib/server/db/schema.ts';
import { coerceField } from '#lib/server/utils/field-kinds.ts';

export const LINK_SUBJECT_KINDS = [
	'work_experience',
	'work_experience_project',
	'side_project'
] as const;
export type LinkSubjectKind = (typeof LINK_SUBJECT_KINDS)[number];

export function parseLinkSubjectKind(value: string): LinkSubjectKind | null {
	return (LINK_SUBJECT_KINDS as readonly string[]).includes(value)
		? (value as LinkSubjectKind)
		: null;
}

/** A note is a line or two, not a document. */
export const RELATED_LINK_NOTE_MAX = 500;

export interface RelatedLink {
	id: number;
	url: string;
	note: string | null;
}

function subjectColumn(kind: LinkSubjectKind) {
	switch (kind) {
		case 'work_experience':
			return related_links.work_experience_id;
		case 'work_experience_project':
			return related_links.work_experience_project_id;
		case 'side_project':
			return related_links.side_project_id;
	}
}

const LINK_COLUMNS = { id: true, url: true, note: true } as const;

/** One entry's links, in the order the applicant put them in. */
export async function linksFor(kind: LinkSubjectKind, id: number): Promise<RelatedLink[]> {
	return db.query.related_links.findMany({
		where: eq(subjectColumn(kind), id),
		orderBy: [asc(related_links.sort), asc(related_links.id)],
		columns: LINK_COLUMNS
	});
}

export type LinkInput =
	{ ok: true; url: string; note: string | null } | { ok: false; error: string };

/**
 * A link as typed into the form, checked: a web address, and a note of a
 * sensible length. A bare host gets `https://`, the way the entry's own URL
 * fields take one.
 */
export function parseLinkInput(body: unknown): LinkInput {
	const raw = (body ?? {}) as { url?: unknown; note?: unknown };
	const url = coerceField('url', typeof raw.url === 'string' ? raw.url : '');
	if (!url.ok) return { ok: false, error: url.error };
	if (url.value === null) return { ok: false, error: 'Add the web address' };
	if (String(url.value).length > 2048) return { ok: false, error: 'That web address is too long' };
	const note = typeof raw.note === 'string' ? raw.note.trim() : '';
	if (note.length > RELATED_LINK_NOTE_MAX) {
		return { ok: false, error: `Keep the note under ${RELATED_LINK_NOTE_MAX} characters` };
	}
	return { ok: true, url: String(url.value), note: note || null };
}

/** Add a link at the end of the entry's list. Ownership is the caller's to check. */
export async function addLink(
	profileId: number,
	kind: LinkSubjectKind,
	id: number,
	input: { url: string; note: string | null }
): Promise<RelatedLink> {
	const column = subjectColumn(kind);
	const [last] = await db
		.select({ sort: max(related_links.sort) })
		.from(related_links)
		.where(eq(column, id));
	const [created] = await db
		.insert(related_links)
		.values({
			profile_id: profileId,
			work_experience_id: kind === 'work_experience' ? id : null,
			work_experience_project_id: kind === 'work_experience_project' ? id : null,
			side_project_id: kind === 'side_project' ? id : null,
			url: input.url,
			note: input.note,
			sort: (last?.sort ?? -1) + 1
		})
		.returning({ id: related_links.id, url: related_links.url, note: related_links.note });
	return created;
}

/**
 * Change or remove one link, scoped to the entry it was asked through. The
 * entry's ownership is the caller's to check; this makes sure the link is
 * that entry's, so an id from another profile changes nothing.
 */
export async function updateLink(
	kind: LinkSubjectKind,
	id: number,
	linkId: number,
	input: { url: string; note: string | null }
): Promise<RelatedLink | null> {
	const [updated] = await db
		.update(related_links)
		.set({ url: input.url, note: input.note, date_updated: new Date() })
		.where(and(eq(related_links.id, linkId), eq(subjectColumn(kind), id)))
		.returning({ id: related_links.id, url: related_links.url, note: related_links.note });
	return updated ?? null;
}

/**
 * A new order for an entry's links, checked against the ids it has now: every
 * one of them, once each, and nothing else. A list that changed since the page
 * read it (a link added or removed in another tab, or by the assistant) is
 * refused rather than half applied.
 */
export function parseLinkOrder(
	body: unknown,
	currentIds: number[]
): { ok: true; order: number[] } | { ok: false; status: 400 | 409; error: string } {
	const order = (body as { order?: unknown } | null)?.order;
	if (!Array.isArray(order) || !order.every((v) => Number.isInteger(v))) {
		return { ok: false, status: 400, error: 'Send the order as a list of link ids' };
	}
	const ids = order as number[];
	const current = new Set(currentIds);
	const same =
		ids.length === currentIds.length &&
		new Set(ids).size === ids.length &&
		ids.every((id) => current.has(id));
	if (!same) {
		return {
			ok: false,
			status: 409,
			error: 'The links changed since this page loaded. Reload it and try again.'
		};
	}
	return { ok: true, order: ids };
}

/**
 * Put an entry's links in the given order, already checked by
 * `parseLinkOrder`. Ownership is the caller's to check.
 */
export async function reorderLinks(
	kind: LinkSubjectKind,
	id: number,
	order: number[]
): Promise<RelatedLink[]> {
	const column = subjectColumn(kind);
	await db.transaction(async (tx) => {
		for (const [sort, linkId] of order.entries()) {
			await tx
				.update(related_links)
				.set({ sort })
				.where(and(eq(related_links.id, linkId), eq(column, id)));
		}
	});
	return linksFor(kind, id);
}

/** A link with whose it is, read by its own id for the profile that owns it. */
export interface OwnedLink extends RelatedLink {
	sort: number;
	kind: LinkSubjectKind;
	subjectId: number;
}

/**
 * One link by its own id, or null when it is gone or another profile's. For
 * the callers that name a link without naming its entry: the MCP verbs that
 * change or remove one.
 */
export async function readOwnedLink(profileId: number, linkId: number): Promise<OwnedLink | null> {
	const row = await db.query.related_links.findFirst({
		where: and(eq(related_links.id, linkId), eq(related_links.profile_id, profileId))
	});
	if (!row) return null;
	const [kind, subjectId] =
		row.work_experience_id !== null
			? (['work_experience', row.work_experience_id] as const)
			: row.work_experience_project_id !== null
				? (['work_experience_project', row.work_experience_project_id] as const)
				: (['side_project', row.side_project_id as number] as const);
	return { id: row.id, url: row.url, note: row.note, sort: row.sort, kind, subjectId };
}

/**
 * Put a removed link back where it was in its list, for an undo. It comes
 * back under a new id. Ownership is the caller's to check.
 */
export async function restoreLink(
	profileId: number,
	kind: LinkSubjectKind,
	id: number,
	link: { url: string; note: string | null; sort: number }
): Promise<RelatedLink> {
	const [created] = await db
		.insert(related_links)
		.values({
			profile_id: profileId,
			work_experience_id: kind === 'work_experience' ? id : null,
			work_experience_project_id: kind === 'work_experience_project' ? id : null,
			side_project_id: kind === 'side_project' ? id : null,
			url: link.url,
			note: link.note,
			sort: link.sort
		})
		.returning({ id: related_links.id, url: related_links.url, note: related_links.note });
	return created;
}

export async function deleteLink(
	kind: LinkSubjectKind,
	id: number,
	linkId: number
): Promise<boolean> {
	const deleted = await db
		.delete(related_links)
		.where(and(eq(related_links.id, linkId), eq(subjectColumn(kind), id)))
		.returning({ id: related_links.id });
	return deleted.length > 0;
}

/**
 * Links as lines for a prompt, under a heading naming whose they are, or ""
 * when there are none.
 *
 * The heading says what they are not as much as what they are: without it a
 * model reads the first URL under a project as the project's own site.
 */
export function formatRelatedLinks(owner: string, links: RelatedLink[]): string {
	if (links.length === 0) return '';
	const lines = links.map((link) => `- ${link.url}${link.note ? ` (${link.note})` : ''}`);
	return [
		`Related pages the applicant listed for ${owner}. They are not its own site; each note says what the page is:`,
		...lines
	].join('\n');
}
