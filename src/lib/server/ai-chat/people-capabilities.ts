/**
 * The people on an applicant's applications, changed by an agent (see
 * `applications/people.ts` and `people` in schema.ts).
 *
 * - `add_person` puts someone on an application. A person already
 *   on the profile under the same name is put on it rather than made twice,
 *   and only their empty details are filled: a detail that differs from what
 *   is stored is refused, and is edit_person's to change. Nothing is
 *   replaced, so it is Tier 1 like any add; its undo takes them off again,
 *   deletes someone it made and empties what it filled.
 * - `edit_person` changes a person's details, on every application they are
 *   on. Graded like any edit: writing over what is there waits for the
 *   applicant, filling an empty detail does not.
 * - `delete_person` deletes a person from the profile and every application.
 *   Always a request. Its undo brings them back on the applications that are
 *   still there.
 *
 * Their role on an application is not an agent's to change after the add: it
 * is a choice on the People card, where the applicant sees what it is for.
 *
 * Only over MCP, like the related-link verbs: in the app the people are a card
 * on the application's page, and no chat page is offered these verbs.
 */
import { contactRoleValues } from '#lib/application-records.ts';
import { isContactRole, type PersonFields } from '#lib/people.ts';
import {
	applicationIsOwned,
	createPerson,
	deletePerson,
	findPersonByName,
	isOnApplication,
	linkPerson,
	parsePersonFields,
	parseRole,
	personLinks,
	pruneUnlinkedPeople,
	readOwnedPerson,
	restorePerson,
	unlinkPerson,
	updatePerson,
	type PersonRow,
	type PersonSnapshot
} from '#lib/server/applications/people.ts';
import type { CapabilityDef, CapabilityTarget, ProposedChange } from './capabilities';
import type { FieldKind } from '#lib/server/utils/field-kinds.ts';

export type PeopleCapability = 'add_person' | 'edit_person' | 'delete_person';

export const PEOPLE_CAPABILITY_NAMES: PeopleCapability[] = [
	'add_person',
	'edit_person',
	'delete_person'
];

export function isPeopleCapability(name: string): name is PeopleCapability {
	return (PEOPLE_CAPABILITY_NAMES as string[]).includes(name);
}

/** The verbs that wait for the applicant whatever the person holds. */
export function peopleAlwaysAsks(name: string): boolean {
	return name === 'delete_person';
}

/** A person's details, as fields: `person.<column>`. */
const DETAILS = ['name', 'organisation', 'job_title', 'email', 'phone', 'links', 'note'] as const;
type Detail = (typeof DETAILS)[number];
const key = (detail: Detail) => `person.${detail}`;
const ROLE = 'person.role';

const DETAIL_FIELDS: Record<string, FieldKind> = Object.fromEntries(
	DETAILS.map((detail) => [key(detail), detail === 'links' ? 'stringArray' : 'string'])
);

const LABELS: Record<Detail, string> = {
	name: 'Name',
	organisation: 'Works at',
	job_title: 'Job title',
	email: 'Email',
	phone: 'Phone',
	links: 'Links',
	note: 'Note'
};

/** The details sent, without their prefix, for `parsePersonFields`. */
function sentDetails(fields: Record<string, unknown>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const detail of DETAILS) if (key(detail) in fields) out[detail] = fields[key(detail)];
	return out;
}

/** A stored person as fields, the way `current` reports them. */
function asFields(person: PersonRow): Record<string, unknown> {
	return Object.fromEntries(DETAILS.map((detail) => [key(detail), person[detail]]));
}

function shown(value: unknown): string {
	if (Array.isArray(value)) return value.length ? value.join(', ') : '—';
	return typeof value === 'string' && value ? value : '—';
}

function isBlank(value: unknown): boolean {
	return (
		value === null ||
		value === undefined ||
		value === '' ||
		(Array.isArray(value) && value.length === 0)
	);
}

function sameValue(a: unknown, b: unknown): boolean {
	if (Array.isArray(a) || Array.isArray(b)) {
		return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
	}
	return (a ?? null) === (b ?? null);
}

const ROLE_LIST = contactRoleValues.join(', ');

const READ_IDS = `"person_id" is the bracketed id read_application lists under the application's
people.`;

/* ------------------------------------------------------------------ *
 * add_person
 * ------------------------------------------------------------------ */

const addPerson: CapabilityDef = {
	title: 'Add a person to this application',
	fields: { ...DETAIL_FIELDS, [ROLE]: 'string' },
	requiredFields: [key('name')],
	// No page offers this; MCP names the application through `mcp/entities.ts`.
	resolve: async () => null,
	authorize: (t, actor) => applicationIsOwned(actor.profileId, t.id),
	current: async (t, actor) => {
		// The person this name already is on the profile, if any, and whether
		// they are on this application already. Read again from the name the
		// call sends, in `validate` and `apply`, since `current` does not see it.
		return { application_id: t.id, profile_id: actor.profileId };
	},

	contract: `Put a person on this application: someone the applicant deals with for it,
such as the recruiter, the hiring manager or an interviewer, with how to reach
them. Add only what the applicant told you or what a document of theirs says
(a transcript, an email). Never look a person up elsewhere to fill in their
details.

"person.name" is required. "person.role" is what they are on this application,
one of: ${ROLE_LIST}. The rest are optional: "person.organisation" (where they
work), "person.job_title", "person.email", "person.phone", "person.links" (web
addresses: a LinkedIn profile, a personal site) and "person.note" (a line or
two, at most 2000 characters).

A person belongs to the profile, not to one application. When someone with
the same name is already on the profile (on another application), this puts
that person on this application too, and fills only the details they do not
have yet. To change a detail they do have, use edit_person.`,

	validate: (fields) => {
		const details = parsePersonFields(sentDetails(fields));
		if (!details.ok) return { ok: false, error: details.error };
		const role = parseRole(fields[ROLE]);
		if (!role.ok) return { ok: false, error: role.error };
		return { ok: true };
	},

	beforeImage: async (t, _current, actor, fields) => {
		const parsed = parsePersonFields(sentDetails(fields));
		const name = parsed.ok ? (parsed.value.name ?? '') : '';
		const existing = name ? await findPersonByName(actor.profileId, name) : null;
		return {
			application_id: t.id,
			existing: existing ? { id: existing.id, ...asFields(existing) } : null,
			adding: { ...sentDetails(fields), role: fields[ROLE] ?? null }
		};
	},
	guardedKeys: [],

	describeChanges: (fields, previous): ProposedChange[] => {
		const adding = (previous.adding ?? {}) as Record<string, unknown>;
		const role = isContactRole(adding.role) ? ` (${String(adding.role).replace(/_/g, ' ')})` : '';
		return [
			{
				field: key('name'),
				label: previous.existing ? 'Person already in your applications' : 'Person',
				from: '—',
				to: `${shown(fields[key('name')])}${role}`
			}
		];
	},

	apply: async (t, fields, _current, actor) => {
		const parsed = parsePersonFields(sentDetails(fields));
		if (!parsed.ok) throw new Error(parsed.error);
		const role = parseRole(fields[ROLE]);
		if (!role.ok) throw new Error(role.error);
		const details = parsed.value as PersonFields;

		const existing = await findPersonByName(actor.profileId, details.name);
		let person: PersonRow;
		if (existing) {
			if (await isOnApplication(t.id, existing.id)) {
				throw new Error(
					`${existing.name} is already on this application (person ${existing.id}). ` +
						`Use edit_person to change their details.`
				);
			}
			// Fill what they lack. A detail that says something else is refused
			// rather than written over: that is an edit, and it may need approval.
			const fill: Partial<PersonFields> = {};
			for (const detail of DETAILS) {
				if (detail === 'name' || !(key(detail) in fields)) continue;
				const value = details[detail];
				if (isBlank(value) || sameValue(value, existing[detail])) continue;
				if (!isBlank(existing[detail])) {
					throw new Error(
						`${existing.name} is already in this applicant's applications (person ` +
							`${existing.id}) with a different ${LABELS[detail].toLowerCase()}. Add them ` +
							`without it, then use edit_person to change it.`
					);
				}
				(fill as Record<string, unknown>)[detail] = value;
			}
			person = (await updatePerson(actor.profileId, existing.id, fill)) ?? existing;
		} else {
			person = await createPerson(actor.profileId, details);
		}
		await linkPerson(t.id, person.id, role.value);
		// The person, so the history names them and the undo finds them.
		return { id: person.id, label: person.name, path: `/applications/${t.id}` };
	},

	// The logged target is the person, which `authorize` (written for the
	// application) does not answer for.
	authorizeRevert: async (t, actor) => (await readOwnedPerson(actor.profileId, t.id)) !== null,

	revert: async (t, previous, actor) => {
		const applicationId = Number(previous.application_id);
		const existing = previous.existing as Record<string, unknown> | null;
		if (!existing) {
			// Someone this made: off the application, and gone if on nothing else.
			const { removed } = await unlinkPerson(actor.profileId, applicationId, t.id);
			if (!removed) throw new Error('That person is no longer on that application.');
			return;
		}
		await unlinkPerson(actor.profileId, applicationId, t.id);
		// Empty again what this filled, where it still holds what this wrote.
		const person = await readOwnedPerson(actor.profileId, t.id);
		if (!person) return;
		const adding = (previous.adding ?? {}) as Record<string, unknown>;
		const parsed = parsePersonFields(adding, { partial: true });
		if (!parsed.ok) return;
		const empty: Partial<PersonFields> = {};
		for (const detail of DETAILS) {
			if (detail === 'name') continue;
			const was = existing[key(detail)];
			const wrote = parsed.value[detail];
			if (isBlank(was) && !isBlank(wrote) && sameValue(person[detail], wrote)) {
				(empty as Record<string, unknown>)[detail] = detail === 'links' ? [] : null;
			}
		}
		await updatePerson(actor.profileId, t.id, empty);
	}
};

/* ------------------------------------------------------------------ *
 * edit_person and delete_person: named by the person
 * ------------------------------------------------------------------ */

const personBase = {
	// No page offers these; MCP names the person through `mcp/entities.ts`.
	resolve: async () => null,
	authorize: async (t: CapabilityTarget, actor: { profileId: number }) =>
		(await readOwnedPerson(actor.profileId, t.id)) !== null,
	current: async (t: CapabilityTarget, actor: { profileId: number }) => {
		const person = await readOwnedPerson(actor.profileId, t.id);
		return person ? { ...asFields(person), person } : {};
	}
};

const editPerson: CapabilityDef = {
	...personBase,
	title: "Change a person's details",
	fields: DETAIL_FIELDS,

	contract: `Change the details of one of the people on the applicant's applications: their
name, where they work ("person.organisation"), "person.job_title",
"person.email", "person.phone", "person.links" (web addresses) or "person.note".
Send only what changes; null clears a detail. ${READ_IDS}

A person's details are the same on every application they are on. Filling a
detail they do not have applies at once; writing over one, or clearing it,
waits for the applicant's approval. "person.links" is written whole: send the
links they already have as well as a new one. Their role on an application is
changed on the application's People card, not here.`,

	validate: (fields, current) => {
		if (!current.person) return { ok: false, error: 'That person is no longer there.' };
		if (key('name') in fields && isBlank(fields[key('name')])) {
			return {
				ok: false,
				error: 'A person needs a name. To take them off, use delete_person.'
			};
		}
		const parsed = parsePersonFields(sentDetails(fields), { partial: true });
		return parsed.ok ? { ok: true } : { ok: false, error: parsed.error };
	},

	describeChanges: (fields, previous): ProposedChange[] =>
		DETAILS.filter((detail) => key(detail) in fields).map((detail) => ({
			field: key(detail),
			label: LABELS[detail],
			from: shown(previous[key(detail)]),
			to: shown(fields[key(detail)])
		})),

	apply: async (t, fields, _current, actor) => {
		const parsed = parsePersonFields(sentDetails(fields), { partial: true });
		if (!parsed.ok) throw new Error(parsed.error);
		const updated = await updatePerson(actor.profileId, t.id, parsed.value);
		if (!updated) throw new Error('That person is no longer there.');
	},

	revert: async (t, previous, actor) => {
		const back: Record<string, unknown> = {};
		for (const detail of DETAILS) {
			if (key(detail) in previous) back[detail] = previous[key(detail)];
		}
		if (Object.keys(back).length === 0) {
			throw new Error('edit_person recorded no details this can put back');
		}
		const parsed = parsePersonFields(back, { partial: true });
		if (!parsed.ok) throw new Error(parsed.error);
		const updated = await updatePerson(actor.profileId, t.id, parsed.value);
		if (!updated) throw new Error('That person is no longer there.');
	}
};

const removePerson: CapabilityDef = {
	...personBase,
	title: 'Delete a person',
	fields: {},
	noFieldsNeeded: true,
	tierFor: () => ({
		tier: 2,
		reason: 'Deleting a person takes them and their details off every application they are on.'
	}),

	contract: `Delete one of the people on the applicant's applications: their details, and
their place on every application they are on. ${READ_IDS} It always waits for
their approval, and they can undo it afterwards. To take someone off one
application only, the applicant does that on its People card.`,

	validate: (_fields, current) =>
		current.person ? { ok: true } : { ok: false, error: 'That person is no longer there.' },

	beforeImage: async (t, current) => {
		const person = current.person as PersonRow | undefined;
		if (!person) return { removed: null };
		const snapshot: PersonSnapshot = {
			name: person.name,
			organisation: person.organisation,
			job_title: person.job_title,
			email: person.email,
			phone: person.phone,
			links: person.links,
			note: person.note,
			links_to: await personLinks(t.id)
		};
		return { removed: snapshot };
	},
	guardedKeys: [],

	describeChanges: (_fields, previous): ProposedChange[] => {
		const removed = previous.removed as PersonSnapshot | null;
		const on = removed?.links_to.length ?? 0;
		return [
			{
				field: key('name'),
				label: 'Person',
				from: removed ? `${removed.name}, on ${on} application${on === 1 ? '' : 's'}` : '—',
				to: '—'
			}
		];
	},

	apply: async (t, _fields, _current, actor) => {
		if (!(await deletePerson(actor.profileId, t.id))) {
			throw new Error('That person is no longer there.');
		}
	},

	// The person is gone, so `authorize` cannot answer; `restorePerson` puts
	// them back only on applications that are still the profile's.
	authorizeRevert: async () => true,

	revert: async (_t, previous, actor) => {
		const removed = previous.removed as PersonSnapshot | null;
		if (!removed) throw new Error('Which person was deleted was not recorded.');
		const restored = await restorePerson(actor.profileId, removed);
		// None of their applications is left: there is nothing to put them on.
		if ((await pruneUnlinkedPeople(actor.profileId, [restored.id])) > 0) {
			throw new Error('None of the applications that person was on is still there.');
		}
	}
};

export const PEOPLE_CAPABILITIES: Record<PeopleCapability, CapabilityDef> = {
	add_person: addPerson,
	edit_person: editPerson,
	delete_person: removePerson
};
