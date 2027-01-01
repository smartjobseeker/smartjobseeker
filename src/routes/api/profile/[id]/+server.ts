import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq, ne } from 'drizzle-orm';
import { profiles } from '#lib/server/db/schema.ts';
import { parseIntParam, requireAuth } from '#lib/server/utils/api-helpers.ts';
import { coerceFields, type FieldKind } from '#lib/server/utils/field-kinds.ts';
import { parseBody, profileUpdateSchema } from '#lib/server/validation/api-schemas.ts';
import { recordProfileRowEdit } from '#lib/server/profile/profile-row-history.ts';
import { asOtherProfiles } from '#lib/other-profiles.ts';
import { slugRefusal } from '#lib/server/profile/slug-rules.ts';
import { slugChangeRateLimiter } from '#lib/server/middleware/rate-limit.ts';
import type { Place } from '#lib/data/places.ts';

/**
 * The profile row's own editable columns.
 *
 * Declared here rather than in `PROFILE_RESOURCES` because the profile is not
 * one of its sections: it has no `status` to hide behind, its owner is
 * `user_id` rather than `profile_id`, and its slug needs canonicalizing and a
 * uniqueness check that nothing else needs. One member with three exceptions is
 * not a member. What it does share is the coercion — there is one of those now,
 * and this goes through it.
 */
const PROFILE_FIELDS: Record<string, FieldKind> = {
	name: 'string',
	slug: 'string',
	title: 'string',
	subtitle: 'string',
	headline: 'string',
	summary: 'string',
	about_me_text: 'string',
	looking_for_text: 'string',
	email_address: 'string',
	phone_number: 'string',
	personal_website: 'string',
	location: 'string',
	location_url: 'string',
	location_timezone: 'string',
	linkedin_profile: 'string',
	github_profile: 'string',
	country_code: 'string',
	company_name: 'string',
	street_address: 'string',
	postal_code: 'string',
	city: 'string',
	vat_id: 'string',
	kvk_number: 'string',
	business_activities: 'string',
	browser_language: 'string',
	browser_timezone: 'string'
};

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const user = requireAuth(locals);
	const profileId = parseIntParam(params.id, 'profile');

	// Verify ownership
	const profile = await db.query.profiles.findFirst({
		where: and(eq(profiles.id, profileId), eq(profiles.user_id, user.id))
	});

	if (!profile) {
		error(403, 'Access denied');
	}

	const data: Record<string, unknown> = parseBody(profileUpdateSchema, await request.json());

	// Validate and process slug if provided
	if (data.slug !== undefined && data.slug && (data.slug as string).trim()) {
		const slug = (data.slug as string)
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/(^-|-$)/g, '');

		if (slug.length < 2) {
			error(400, 'Slug must be at least 2 characters');
		}

		if (slug.length > 50) {
			error(400, 'Slug must be 50 characters or less');
		}

		// The one it has is never refused: the forms send it along.
		if (slug !== profile.slug) {
			const refusal = slugRefusal(slug);
			if (refusal) error(400, refusal);

			// Asked before the look-up: whether an address is taken tells that
			// somebody has a profile under that name (SEC-127).
			if (!(await slugChangeRateLimiter.consumeKey(user.id))) {
				error(429, 'You have tried many addresses today. Please try again tomorrow.');
			}
		}

		// Check if slug is already taken by another profile
		const existingProfile = await db.query.profiles.findFirst({
			where: and(eq(profiles.slug, slug), ne(profiles.id, profileId))
		});

		if (existingProfile) {
			error(400, 'This URL slug is already taken');
		}

		data.slug = slug;
	}

	// The picked place and the other profiles are objects, which no field kind is:
	// the schema checked them.
	const { place, other_profiles, ...fields } = data;
	const coerced = coerceFields(PROFILE_FIELDS, fields);
	if (!coerced.ok) {
		error(400, coerced.error);
	}

	await db
		.update(profiles)
		.set({
			...coerced.values,
			...(place !== undefined ? { place: place as Place | null } : {}),
			...(other_profiles !== undefined ? { other_profiles: asOtherProfiles(other_profiles) } : {}),
			date_updated: new Date(),
			// Most of these fields print; the few that do not (the slug) cost one
			// "out of date" too many on the Resumes & CVs page, not a missed one.
			printed_updated: new Date()
		})
		.where(eq(profiles.id, profileId));

	await recordProfileRowEdit(profileId, coerced.values, profile);

	return json({ success: true });
};
