/**
 * The people on an applicant's applications (`people` and `application_people`
 * in schema.ts): the routes behind the People card, the assistant's verbs
 * (ai-chat/people-capabilities.ts), the export and the deletes all go through
 * here.
 *
 * Ownership: a person is checked against the profile by every function that
 * takes a person id, and an application id is the caller's to have checked
 * (the page's load, or the capability's `authorize`), the way the related
 * links module leaves its entry to the caller.
 */
import { and, asc, eq, inArray, max, ne, notExists, sql } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { application_people, applications, people } from '#lib/server/db/schema.ts';
import { coerceField } from '#lib/server/utils/field-kinds.ts';
import { contactRoleValues, type ContactRole } from '#lib/application-records.ts';
import {
	PERSON_LIMITS,
	isContactRole,
	normalisePersonName,
	type ApplicationPerson,
	type PersonFields
} from '#lib/people.ts';

const PERSON_COLUMNS = {
	id: people.id,
	name: people.name,
	organisation: people.organisation,
	job_title: people.job_title,
	email: people.email,
	phone: people.phone,
	links: people.links,
	note: people.note
} as const;

export type PersonRow = Omit<ApplicationPerson, 'role' | 'elsewhere'>;

function label(job: { title: string | null; company: string | null } | null): string {
	return [job?.title ?? 'Application', job?.company].filter(Boolean).join(' at ');
}

/**
 * The people on one application, in the order they were added, each with the
 * other applications they are on.
 */
export async function peopleForApplication(applicationId: number): Promise<ApplicationPerson[]> {
	const rows = await db
		.select({ ...PERSON_COLUMNS, role: application_people.role })
		.from(application_people)
		.innerJoin(people, eq(people.id, application_people.person_id))
		.where(eq(application_people.application_id, applicationId))
		.orderBy(asc(application_people.sort), asc(application_people.id));
	if (rows.length === 0) return [];

	const others = await db.query.application_people.findMany({
		where: and(
			inArray(
				application_people.person_id,
				rows.map((row) => row.id)
			),
			ne(application_people.application_id, applicationId)
		),
		columns: { person_id: true, application_id: true, role: true },
		with: {
			application: {
				columns: { id: true },
				with: { job: { columns: { title: true, company: true } } }
			}
		},
		orderBy: [asc(application_people.application_id)]
	});

	return rows.map((row) => ({
		...row,
		role: isContactRole(row.role) ? row.role : null,
		elsewhere: others
			.filter((other) => other.person_id === row.id)
			.map((other) => ({
				id: other.application_id,
				label: label(other.application?.job ?? null),
				role: isContactRole(other.role) ? other.role : null
			}))
	}));
}

/** Whether an application is the profile's. */
export async function applicationIsOwned(
	profileId: number,
	applicationId: number
): Promise<boolean> {
	const [row] = await db
		.select({ id: applications.id })
		.from(applications)
		.where(and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)));
	return !!row;
}

/** Everyone on the profile, by name, for "add someone already here". */
export async function profilePeople(
	profileId: number
): Promise<{ id: number; name: string; organisation: string | null }[]> {
	return db
		.select({ id: people.id, name: people.name, organisation: people.organisation })
		.from(people)
		.where(eq(people.profile_id, profileId))
		.orderBy(asc(people.name), asc(people.id));
}

/** One person on the profile, or null when they are gone or someone else's. */
export async function readOwnedPerson(profileId: number, personId: number) {
	const [row] = await db
		.select(PERSON_COLUMNS)
		.from(people)
		.where(and(eq(people.id, personId), eq(people.profile_id, profileId)));
	return row ?? null;
}

/** A person with this name, whatever its case, accents and punctuation, or null. */
export async function findPersonByName(profileId: number, name: string) {
	const wanted = normalisePersonName(name);
	if (!wanted) return null;
	const rows = await db
		.select(PERSON_COLUMNS)
		.from(people)
		.where(eq(people.profile_id, profileId))
		.orderBy(asc(people.id));
	return rows.find((row) => normalisePersonName(row.name) === wanted) ?? null;
}

/** Which applications a person is on, with their role on each. */
export async function personLinks(
	personId: number
): Promise<{ application_id: number; role: string | null; sort: number }[]> {
	return db
		.select({
			application_id: application_people.application_id,
			role: application_people.role,
			sort: application_people.sort
		})
		.from(application_people)
		.where(eq(application_people.person_id, personId))
		.orderBy(asc(application_people.application_id));
}

export async function isOnApplication(applicationId: number, personId: number): Promise<boolean> {
	const [row] = await db
		.select({ id: application_people.id })
		.from(application_people)
		.where(
			and(
				eq(application_people.application_id, applicationId),
				eq(application_people.person_id, personId)
			)
		);
	return !!row;
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

function text(raw: unknown, max: number, what: string): Parsed<string | null> {
	if (raw === null || raw === undefined) return { ok: true, value: null };
	if (typeof raw !== 'string' && typeof raw !== 'number') {
		return { ok: false, error: `The ${what} has to be text` };
	}
	const value = String(raw).trim().replace(/\s+/g, ' ');
	if (value.length > max) return { ok: false, error: `Keep the ${what} under ${max} characters` };
	return { ok: true, value: value || null };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Between two addresses in text: a new line, or a comma with a space or another
 * address after it, which starts with http(s):// or www. A comma anywhere else
 * is part of the address. The space is left for `coerceField` to trim: matching
 * runs of it here takes quadratic time on a long one.
 */
const LINK_BREAK = /\n|,(?=\s|https?:\/\/|www\.|$)/i;

/** Web addresses, from a list or from text with one per line or comma. */
function parseLinks(raw: unknown): Parsed<string[]> {
	if (raw === null || raw === undefined) return { ok: true, value: [] };
	const items = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(LINK_BREAK) : null;
	if (!items) return { ok: false, error: 'Send the links as a list of web addresses' };
	const links: string[] = [];
	for (const item of items) {
		if (typeof item !== 'string') return { ok: false, error: 'A link has to be a web address' };
		const url = coerceField('url', item);
		if (!url.ok) return { ok: false, error: url.error };
		if (url.value === null) continue;
		const value = String(url.value);
		if (value.length > PERSON_LIMITS.link) return { ok: false, error: 'That link is too long' };
		if (!links.includes(value)) links.push(value);
	}
	if (links.length > PERSON_LIMITS.links) {
		return { ok: false, error: `Keep it to ${PERSON_LIMITS.links} links` };
	}
	return { ok: true, value: links };
}

/**
 * The fields of a person as sent, checked. With `partial`, a field that is not
 * sent is not in the result, so an edit changes only what it names; a name
 * that is sent still has to be there.
 */
export function parsePersonFields(
	body: unknown,
	options: { partial?: boolean } = {}
): Parsed<Partial<PersonFields>> {
	const raw = (body ?? {}) as Record<string, unknown>;
	const out: Partial<PersonFields> = {};
	const sent = (key: string) => !options.partial || key in raw;

	if (sent('name')) {
		const name = text(raw.name, PERSON_LIMITS.name, 'name');
		if (!name.ok) return name;
		if (!name.value) return { ok: false, error: 'Add their name' };
		out.name = name.value;
	}
	for (const [key, what] of [
		['organisation', 'organisation'],
		['job_title', 'job title']
	] as const) {
		if (!sent(key)) continue;
		const value = text(raw[key], PERSON_LIMITS[key], what);
		if (!value.ok) return value;
		out[key] = value.value;
	}
	if (sent('email')) {
		const email = text(raw.email, PERSON_LIMITS.email, 'email address');
		if (!email.ok) return email;
		if (email.value && !EMAIL.test(email.value)) {
			return { ok: false, error: `"${email.value}" is not an email address` };
		}
		out.email = email.value;
	}
	if (sent('phone')) {
		const phone = text(raw.phone, PERSON_LIMITS.phone, 'phone number');
		if (!phone.ok) return phone;
		if (
			phone.value &&
			(!/^[+\d\s().\-/]+$/.test(phone.value) || phone.value.replace(/\D/g, '').length < 6)
		) {
			return { ok: false, error: `"${phone.value}" is not a phone number` };
		}
		out.phone = phone.value;
	}
	if (sent('links')) {
		const links = parseLinks(raw.links);
		if (!links.ok) return links;
		out.links = links.value;
	}
	if (sent('note')) {
		if (raw.note !== null && raw.note !== undefined && typeof raw.note !== 'string') {
			return { ok: false, error: 'The note has to be text' };
		}
		const note = typeof raw.note === 'string' ? raw.note.trim() : '';
		if (note.length > PERSON_LIMITS.note) {
			return { ok: false, error: `Keep the note under ${PERSON_LIMITS.note} characters` };
		}
		out.note = note || null;
	}
	return { ok: true, value: out };
}

export function parseRole(raw: unknown): Parsed<ContactRole | null> {
	if (raw === null || raw === undefined || raw === '') return { ok: true, value: null };
	if (isContactRole(raw)) return { ok: true, value: raw };
	return {
		ok: false,
		error: `The role is one of ${contactRoleValues.join(', ')}, or left out`
	};
}

/** Make a person on the profile. */
export async function createPerson(profileId: number, fields: PersonFields): Promise<PersonRow> {
	const [created] = await db
		.insert(people)
		.values({ ...fields, profile_id: profileId })
		.returning(PERSON_COLUMNS);
	return created;
}

/** Change a person's details. Only the fields given change. */
export async function updatePerson(
	profileId: number,
	personId: number,
	fields: Partial<PersonFields>
): Promise<PersonRow | null> {
	if (Object.keys(fields).length === 0) return readOwnedPerson(profileId, personId);
	const [updated] = await db
		.update(people)
		.set({ ...fields, date_updated: new Date() })
		.where(and(eq(people.id, personId), eq(people.profile_id, profileId)))
		.returning(PERSON_COLUMNS);
	return updated ?? null;
}

/**
 * Put a person on an application, at the end of its list. A person already on
 * it keeps their place; the role is set either way.
 */
export async function linkPerson(
	applicationId: number,
	personId: number,
	role: ContactRole | null,
	sort?: number
): Promise<void> {
	const [last] = await db
		.select({ sort: max(application_people.sort) })
		.from(application_people)
		.where(eq(application_people.application_id, applicationId));
	await db
		.insert(application_people)
		.values({
			application_id: applicationId,
			person_id: personId,
			role,
			sort: sort ?? (last?.sort ?? -1) + 1
		})
		.onConflictDoUpdate({
			target: [application_people.application_id, application_people.person_id],
			set: { role }
		});
}

/** Change what a person is on one application. False when they are not on it. */
export async function setPersonRole(
	applicationId: number,
	personId: number,
	role: ContactRole | null
): Promise<boolean> {
	const updated = await db
		.update(application_people)
		.set({ role })
		.where(
			and(
				eq(application_people.application_id, applicationId),
				eq(application_people.person_id, personId)
			)
		)
		.returning({ id: application_people.id });
	return updated.length > 0;
}

/**
 * Take a person off an application. Someone left on no application is deleted
 * with it: their details were kept for the applications, and nothing shows a
 * person who is on none.
 */
export async function unlinkPerson(
	profileId: number,
	applicationId: number,
	personId: number
): Promise<{ removed: boolean; deleted: boolean }> {
	const removed = await db
		.delete(application_people)
		.where(
			and(
				eq(application_people.application_id, applicationId),
				eq(application_people.person_id, personId)
			)
		)
		.returning({ id: application_people.id });
	if (removed.length === 0) return { removed: false, deleted: false };
	const deleted = await pruneUnlinkedPeople(profileId, [personId]);
	return { removed: true, deleted: deleted > 0 };
}

/**
 * Delete the people on a profile who are on no application any more, or only
 * those among `personIds`. Called after an application is deleted or a person
 * is taken off one. Returns how many went.
 */
export async function pruneUnlinkedPeople(
	profileId: number,
	personIds?: number[]
): Promise<number> {
	if (personIds && personIds.length === 0) return 0;
	const deleted = await db
		.delete(people)
		.where(
			and(
				eq(people.profile_id, profileId),
				personIds ? inArray(people.id, personIds) : sql`true`,
				notExists(
					db
						.select({ id: application_people.id })
						.from(application_people)
						.where(eq(application_people.person_id, people.id))
				)
			)
		)
		.returning({ id: people.id });
	return deleted.length;
}

/** Delete a person from the profile and every application they are on. */
export async function deletePerson(profileId: number, personId: number): Promise<boolean> {
	const deleted = await db
		.delete(people)
		.where(and(eq(people.id, personId), eq(people.profile_id, profileId)))
		.returning({ id: people.id });
	return deleted.length > 0;
}

/** A person and the applications they were on, as kept for an undo. */
export interface PersonSnapshot extends PersonFields {
	links_to: { application_id: number; role: string | null; sort: number }[];
}

/**
 * Bring back a deleted person under a new id, on the applications of theirs
 * that are still there and still the profile's.
 */
export async function restorePerson(
	profileId: number,
	snapshot: PersonSnapshot
): Promise<PersonRow> {
	const created = await createPerson(profileId, {
		name: snapshot.name,
		organisation: snapshot.organisation,
		job_title: snapshot.job_title,
		email: snapshot.email,
		phone: snapshot.phone,
		links: snapshot.links,
		note: snapshot.note
	});
	const ids = snapshot.links_to.map((link) => link.application_id);
	const owned = ids.length
		? await db
				.select({ id: applications.id })
				.from(applications)
				.where(and(inArray(applications.id, ids), eq(applications.profile_id, profileId)))
		: [];
	const ownedIds = new Set(owned.map((row) => row.id));
	for (const link of snapshot.links_to) {
		if (!ownedIds.has(link.application_id)) continue;
		await linkPerson(
			link.application_id,
			created.id,
			isContactRole(link.role) ? link.role : null,
			link.sort
		);
	}
	return created;
}

/**
 * The people on an application as lines for a reader: read_application, and
 * anything else that hands them to a model.
 */
export function formatPeople(list: ApplicationPerson[]): string {
	return list
		.map((person) => {
			const what = [person.role?.replace(/_/g, ' '), person.job_title, person.organisation]
				.filter(Boolean)
				.join(', ');
			const ways = [person.email, person.phone, ...person.links].filter(Boolean).join(', ');
			const also = person.elsewhere.length
				? ` Also on: ${person.elsewhere.map((app) => `[${app.id}] ${app.label}`).join('; ')}.`
				: '';
			return (
				`- person [${person.id}] ${person.name}${what ? ` (${what})` : ''}` +
				`${ways ? ` — ${ways}` : ''}${person.note ? `. Note: ${person.note}` : ''}${also}`
			);
		})
		.join('\n');
}
