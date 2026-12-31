import type { Actions, PageServerLoad } from './$types';
import { fail } from '@sveltejs/kit';
import { requireAuth } from '#lib/server/auth/guards.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { users } from '#lib/server/db/schema.ts';
import { termsVersion } from '#lib/server/legal/texts.ts';
import {
	giveSpecialCategoriesConsent,
	specialCategoriesStatus,
	withdrawSpecialCategoriesConsent
} from '#lib/server/legal/special-categories.ts';

export const load: PageServerLoad = async (event) => {
	const user = requireAuth(event);
	const currentVersion = termsVersion();

	const [row, specialCategories] = await Promise.all([
		db.query.users.findFirst({
			where: eq(users.id, user.id),
			columns: { terms_accepted_at: true, terms_version: true, analytics_consented_at: true }
		}),
		specialCategoriesStatus(user.id)
	]);

	return {
		// Where the terms and privacy policy live once the signup page is behind
		// them, and which version this account agreed to. Null when the instance
		// publishes no terms, and the card is not shown. The acceptance is null
		// on accounts the gate never asked (impersonated, demo copies).
		legal: currentVersion
			? {
					currentVersion,
					acceptedVersion: row?.terms_version ?? null,
					acceptedAt: row?.terms_accepted_at ?? null
				}
			: null,
		analyticsConsentedAt: row?.analytics_consented_at ?? null,
		// The consent CV and document uploads ask for (legal/special-categories.ts),
		// with a way to give it ahead or take it back. Null when not asked.
		specialCategories
	};
};

export const actions: Actions = {
	/**
	 * Whether our own analytics may link their visits to their account.
	 *
	 * Everything else the site does on a device is login and preferences, and
	 * the analytics without this link are anonymous statistics on our own
	 * server, so nothing here needs a banner. The link is the part the Dutch
	 * analytics exemption does not cover, which is why it is off until they
	 * turn it on. See users.analytics_consented_at.
	 */
	analytics: async (event) => {
		const user = requireAuth(event);
		if (event.locals.adminUser) {
			return fail(403, { error: 'Only the account holder can change this.' });
		}
		const enabled = (await event.request.formData()).get('enabled') === 'on';
		await db
			.update(users)
			.set({ analytics_consented_at: enabled ? new Date() : null })
			.where(eq(users.id, user.id));
		return { ok: true };
	},
	giveSpecialCategories: async (event) => {
		const user = requireAuth(event);
		// An admin with the account open is not its holder agreeing.
		if (event.locals.adminUser) return fail(403, { error: 'Only the account holder can agree.' });
		await giveSpecialCategoriesConsent(user.id);
		return { ok: true };
	},
	withdrawSpecialCategories: async (event) => {
		const user = requireAuth(event);
		if (event.locals.adminUser) {
			return fail(403, { error: 'Only the account holder can take this back.' });
		}
		await withdrawSpecialCategoriesConsent(user.id);
		return { ok: true };
	}
};
