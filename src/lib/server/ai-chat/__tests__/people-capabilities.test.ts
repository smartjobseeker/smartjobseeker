/**
 * Tests for the people verbs: put someone on an application, change their
 * details, delete them.
 *
 * What is worth pinning: an add reuses a person already on the profile and
 * never writes over their details, which verbs wait for the applicant, and
 * that every undo puts back what was there.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { normalisePersonName } from '#lib/people.ts';

interface Person {
	id: number;
	profile: number;
	name: string;
	organisation: string | null;
	job_title: string | null;
	email: string | null;
	phone: string | null;
	links: string[];
	note: string | null;
}
interface Link {
	application: number;
	person: number;
	role: string | null;
	sort: number;
}

const state = { people: [] as Person[], links: [] as Link[], nextId: 100 };
const PROFILE = 12;
const OWNED_APPLICATIONS = [1, 2];

vi.mock('#lib/server/applications/people.ts', async (importOriginal) => {
	const real = await importOriginal<typeof import('#lib/server/applications/people.ts')>();
	const view = ({ profile: _profile, ...person }: Person) => ({ ...person });
	const owned = (profileId: number, id: number) =>
		state.people.find((p) => p.id === id && p.profile === profileId) ?? null;
	const prune = (profileId: number, ids?: number[]) => {
		const gone = state.people.filter(
			(p) =>
				p.profile === profileId &&
				(!ids || ids.includes(p.id)) &&
				!state.links.some((l) => l.person === p.id)
		);
		state.people = state.people.filter((p) => !gone.includes(p));
		return gone.length;
	};
	return {
		...real,
		applicationIsOwned: (profileId: number, id: number) =>
			Promise.resolve(profileId === PROFILE && OWNED_APPLICATIONS.includes(id)),
		readOwnedPerson: (profileId: number, id: number) => {
			const person = owned(profileId, id);
			return Promise.resolve(person ? view(person) : null);
		},
		findPersonByName: (profileId: number, name: string) => {
			const person = state.people.find(
				(p) => p.profile === profileId && normalisePersonName(p.name) === normalisePersonName(name)
			);
			return Promise.resolve(person ? view(person) : null);
		},
		isOnApplication: (application: number, person: number) =>
			Promise.resolve(
				state.links.some((l) => l.application === application && l.person === person)
			),
		personLinks: (person: number) =>
			Promise.resolve(
				state.links
					.filter((l) => l.person === person)
					.map((l) => ({ application_id: l.application, role: l.role, sort: l.sort }))
			),
		createPerson: (profileId: number, fields: Omit<Person, 'id' | 'profile'>) => {
			const person = { ...fields, id: state.nextId++, profile: profileId };
			state.people.push(person);
			return Promise.resolve(view(person));
		},
		updatePerson: (profileId: number, id: number, fields: Partial<Person>) => {
			const person = owned(profileId, id);
			if (person) Object.assign(person, fields);
			return Promise.resolve(person ? view(person) : null);
		},
		linkPerson: (application: number, person: number, role: string | null, sort = 0) => {
			state.links = state.links.filter(
				(l) => !(l.application === application && l.person === person)
			);
			state.links.push({ application, person, role, sort });
			return Promise.resolve();
		},
		unlinkPerson: (profileId: number, application: number, person: number) => {
			const before = state.links.length;
			state.links = state.links.filter(
				(l) => !(l.application === application && l.person === person)
			);
			const removed = state.links.length < before;
			return Promise.resolve({ removed, deleted: removed && prune(profileId, [person]) > 0 });
		},
		pruneUnlinkedPeople: (profileId: number, ids?: number[]) =>
			Promise.resolve(prune(profileId, ids)),
		deletePerson: (profileId: number, id: number) => {
			const person = owned(profileId, id);
			state.people = state.people.filter((p) => p !== person);
			state.links = state.links.filter((l) => l.person !== id);
			return Promise.resolve(!!person);
		},
		restorePerson: (
			profileId: number,
			snapshot: Person & {
				links_to: { application_id: number; role: string | null; sort: number }[];
			}
		) => {
			const { links_to, ...fields } = snapshot;
			const person = { ...fields, id: state.nextId++, profile: profileId };
			state.people.push(person);
			for (const link of links_to) {
				if (!OWNED_APPLICATIONS.includes(link.application_id)) continue;
				state.links.push({
					application: link.application_id,
					person: person.id,
					role: link.role,
					sort: link.sort
				});
			}
			return Promise.resolve(view(person));
		}
	};
});

const { PEOPLE_CAPABILITIES, peopleAlwaysAsks } = await import('../people-capabilities');
const { tierForWrite } = await import('#lib/server/mcp/tiers.ts');

const ACTOR = { profileId: PROFILE, isStaff: false };
const APPLICATION = { id: 1, label: 'Developer at Acme Corp' };
const add = PEOPLE_CAPABILITIES.add_person;
const edit = PEOPLE_CAPABILITIES.edit_person;
const remove = PEOPLE_CAPABILITIES.delete_person;

beforeEach(() => {
	state.people = [
		{
			id: 7,
			profile: PROFILE,
			name: 'Alex Morgan',
			organisation: 'Hire Partners',
			job_title: null,
			email: 'alex@example.com',
			phone: null,
			links: [],
			note: null
		}
	];
	state.links = [{ application: 2, person: 7, role: 'recruiter', sort: 0 }];
	state.nextId = 100;
});

/** Run an add the way executeCapability does: before-image, then apply. */
async function runAdd(fields: Record<string, unknown>) {
	const current = await add.current(APPLICATION, ACTOR);
	expect(add.validate(fields, current)).toEqual({ ok: true });
	const previous = await add.beforeImage!(APPLICATION, current, ACTOR, fields);
	const target = (await add.apply(APPLICATION, fields, current, ACTOR)) as { id: number };
	return { previous, target };
}

describe('which verbs wait for the applicant', () => {
	it('promises approval for a delete only', () => {
		expect(peopleAlwaysAsks('delete_person')).toBe(true);
		expect(peopleAlwaysAsks('edit_person')).toBe(false);
		expect(peopleAlwaysAsks('add_person')).toBe(false);
	});

	it('lets an edit fill an empty detail and asks before one is written over', () => {
		const current = { 'person.phone': null, 'person.email': 'alex@example.com' };
		const tier = (fields: Record<string, unknown>) =>
			tierForWrite({ capability: 'edit_person', fields, current, recentDirectWrites: 0 }).tier;
		expect(tier({ 'person.phone': '+31 6 1234 5678' })).toBeLessThan(2);
		expect(tier({ 'person.email': 'other@example.com' })).toBe(2);
	});

	it('always asks before a delete', () => {
		expect(
			tierForWrite({ capability: 'delete_person', fields: {}, current: {}, recentDirectWrites: 0 })
				.tier
		).toBe(2);
	});
});

describe('add_person', () => {
	it('refuses a role that is not one of the list, and a person without a name', async () => {
		const current = await add.current(APPLICATION, ACTOR);
		expect(add.validate({ 'person.name': 'Sam Lee', 'person.role': 'boss' }, current).ok).toBe(
			false
		);
		expect(add.validate({ 'person.name': ' ' }, current).ok).toBe(false);
	});

	it('makes someone new and puts them on the application; the undo deletes them', async () => {
		const { previous, target } = await runAdd({
			'person.name': 'Sam Lee',
			'person.role': 'hiring_manager',
			'person.links': ['linkedin.com/in/sam-lee']
		});
		const sam = state.people.find((p) => p.id === target.id)!;
		expect(sam.links).toEqual(['https://linkedin.com/in/sam-lee']);
		expect(state.links).toContainEqual(
			expect.objectContaining({ application: 1, person: sam.id, role: 'hiring_manager' })
		);

		await add.revert!(target as never, previous, ACTOR);
		expect(state.people.some((p) => p.id === sam.id)).toBe(false);
	});

	it('puts a person already on the profile on it, fills only what they lack, and the undo empties it again', async () => {
		const { previous, target } = await runAdd({
			'person.name': 'alex morgan',
			'person.role': 'recruiter',
			'person.email': 'alex@example.com',
			'person.phone': '+31 6 1234 5678'
		});
		expect(target.id).toBe(7);
		expect(state.people).toHaveLength(1);
		expect(state.people[0].phone).toBe('+31 6 1234 5678');
		expect(state.links.filter((l) => l.person === 7)).toHaveLength(2);

		await add.revert!(target as never, previous, ACTOR);
		expect(state.people[0].phone).toBeNull();
		expect(state.people[0].email).toBe('alex@example.com');
		expect(state.links.filter((l) => l.person === 7)).toEqual([
			{ application: 2, person: 7, role: 'recruiter', sort: 0 }
		]);
	});

	it('refuses to write over a detail the person already has', async () => {
		const fields = { 'person.name': 'Alex Morgan', 'person.email': 'new@example.com' };
		const current = await add.current(APPLICATION, ACTOR);
		await expect(add.apply(APPLICATION, fields, current, ACTOR)).rejects.toThrow(/edit_person/);
		expect(state.people[0].email).toBe('alex@example.com');
		expect(state.links).toHaveLength(1);
	});

	it('refuses someone already on this application', async () => {
		state.links.push({ application: 1, person: 7, role: null, sort: 1 });
		const current = await add.current(APPLICATION, ACTOR);
		await expect(
			add.apply(APPLICATION, { 'person.name': 'Alex Morgan' }, current, ACTOR)
		).rejects.toThrow(/already on this application/);
	});
});

describe('edit_person', () => {
	const ALEX = { id: 7, label: 'Alex Morgan' };

	it('reads the person as fields, so an overwrite is seen as one', async () => {
		const current = await edit.current(ALEX, ACTOR);
		expect(current['person.email']).toBe('alex@example.com');
		expect(current['person.phone']).toBeNull();
	});

	it('refuses an emptied name and a person who is not there', async () => {
		const current = await edit.current(ALEX, ACTOR);
		expect(edit.validate({ 'person.name': null }, current).ok).toBe(false);
		expect(edit.validate({ 'person.phone': '123456' }, {}).ok).toBe(false);
	});

	it('changes what it sends, and the undo puts the old value back', async () => {
		const current = await edit.current(ALEX, ACTOR);
		await edit.apply(ALEX, { 'person.email': 'new@example.com' }, current, ACTOR);
		expect(state.people[0].email).toBe('new@example.com');
		await edit.revert!(ALEX, { 'person.email': 'alex@example.com' }, ACTOR);
		expect(state.people[0].email).toBe('alex@example.com');
	});

	it('names what changes for the approval card', () => {
		expect(
			edit.describeChanges!(
				{ 'person.email': 'new@example.com' },
				{ 'person.email': 'alex@example.com' }
			)
		).toEqual([
			{ field: 'person.email', label: 'Email', from: 'alex@example.com', to: 'new@example.com' }
		]);
	});
});

describe('delete_person', () => {
	const ALEX = { id: 7, label: 'Alex Morgan' };

	it('deletes them everywhere, and the undo brings them back on their applications', async () => {
		const current = await remove.current(ALEX, ACTOR);
		const previous = await remove.beforeImage!(ALEX, current, ACTOR, {});
		await remove.apply(ALEX, {}, current, ACTOR);
		expect(state.people).toHaveLength(0);
		expect(state.links).toHaveLength(0);

		await remove.revert!(ALEX, previous, ACTOR);
		expect(state.people).toHaveLength(1);
		expect(state.people[0]).toMatchObject({ name: 'Alex Morgan', email: 'alex@example.com' });
		expect(state.links).toEqual([
			{ application: 2, person: state.people[0].id, role: 'recruiter', sort: 0 }
		]);
	});

	it('names the person and how many applications for the approval card', async () => {
		const current = await remove.current(ALEX, ACTOR);
		const previous = await remove.beforeImage!(ALEX, current, ACTOR, {});
		expect(remove.describeChanges!({}, previous)[0].from).toBe('Alex Morgan, on 1 application');
	});
});
