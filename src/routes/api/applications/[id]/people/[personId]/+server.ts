/**
 * One person on an application.
 *
 *   PATCH  /api/applications/[id]/people/[personId]   — change their details or their
 *                                                       role here: { role, name, email, … },
 *                                                       only what changes
 *   DELETE /api/applications/[id]/people/[personId]   — take them off this application;
 *                                                       someone on no other one is deleted
 *
 * Asked through the application, so a person who is not on it is a 404 even
 * when they are on another of the profile's applications.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import {
	isOnApplication,
	parsePersonFields,
	parseRole,
	peopleForApplication,
	profilePeople,
	setPersonRole,
	unlinkPerson,
	updatePerson
} from '#lib/server/applications/people.ts';
import { requireOwnedApplication } from '../access';

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const { applicationId, profileId } = await requireOwnedApplication(params.id, user.id);
	const personId = parseIntParam(params.personId, 'person');
	if (!(await isOnApplication(applicationId, personId))) error(404, 'Person not found');

	const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
	const fields = parsePersonFields(body, { partial: true });
	if (!fields.ok) error(400, fields.error);
	if ('role' in body) {
		const role = parseRole(body.role);
		if (!role.ok) error(400, role.error);
		await setPersonRole(applicationId, personId, role.value);
	}
	await updatePerson(profileId, personId, fields.value);

	return json({
		people: await peopleForApplication(applicationId),
		profilePeople: await profilePeople(profileId)
	});
};

export const DELETE: RequestHandler = async ({ params, locals }) => {
	const user = requireAuth(locals);
	const { applicationId, profileId } = await requireOwnedApplication(params.id, user.id);
	const personId = parseIntParam(params.personId, 'person');

	const { removed, deleted } = await unlinkPerson(profileId, applicationId, personId);
	if (!removed) error(404, 'Person not found');
	return json({
		deleted,
		people: await peopleForApplication(applicationId),
		profilePeople: await profilePeople(profileId)
	});
};
