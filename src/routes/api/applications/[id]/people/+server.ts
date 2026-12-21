/**
 * The people on an application (`people` and `application_people` in
 * schema.ts).
 *
 *   GET  /api/applications/[id]/people   — the people on it, and everyone on the profile
 *   POST /api/applications/[id]/people   — add someone: { person_id, role } for a person
 *                                          already on the profile, or { name, role, … } for
 *                                          a new one
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireAuth } from '#lib/server/utils/api-helpers.ts';
import {
	createPerson,
	isOnApplication,
	linkPerson,
	parsePersonFields,
	parseRole,
	peopleForApplication,
	profilePeople,
	readOwnedPerson
} from '#lib/server/applications/people.ts';
import type { PersonFields } from '#lib/people.ts';
import { requireOwnedApplication } from './access';

export const GET: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const { applicationId, profileId } = await requireOwnedApplication(params.id, user.id);
	return json({
		people: await peopleForApplication(applicationId),
		profilePeople: await profilePeople(profileId)
	});
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const { applicationId, profileId } = await requireOwnedApplication(params.id, user.id);
	const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;

	const role = parseRole(body.role);
	if (!role.ok) error(400, role.error);

	let personId: number;
	if (body.person_id !== undefined && body.person_id !== null) {
		const id = Number(body.person_id);
		const person = Number.isInteger(id) ? await readOwnedPerson(profileId, id) : null;
		if (!person) error(404, 'That person is not on this profile any more');
		if (await isOnApplication(applicationId, person.id)) {
			error(409, `${person.name} is already on this application`);
		}
		personId = person.id;
	} else {
		const fields = parsePersonFields(body);
		if (!fields.ok) error(400, fields.error);
		personId = (await createPerson(profileId, fields.value as PersonFields)).id;
	}

	await linkPerson(applicationId, personId, role.value);
	return json({
		people: await peopleForApplication(applicationId),
		profilePeople: await profilePeople(profileId)
	});
};
