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

	const userRecord = await db.query.users.findFirst({
		where: eq(users.id, user.id),
		columns: {
			timezone: true,
			time_format: true,
			terms_accepted_at: true,
			terms_version: true,
			twoFactorEnabled: true,
			is_admin: true,
			is_staff: true,
			is_demo: true
		}
	});

	return {
		// The two-step sign-in card. Not for a demo copy, whose link signs the
		// visitor in with a password they never see. The flags are read from
		// the row and not from the session's user, which has lost them when
		// they are held back (auth/second-factor.ts), and the card has to be
		// able to say that they are.
		secondFactor: userRecord?.is_demo
			? null
			: {
					enabled: !!userRecord?.twoFactorEnabled,
					viewedByAdmin: !!event.locals.adminUser,
					holdsRights: !!userRecord?.is_admin || !!userRecord?.is_staff,
					rightsWithheld: !event.locals.adminUser && (event.locals.rightsWithheld ?? false)
				},
		timezone: userRecord?.timezone ?? null,
		timeFormatRaw: userRecord?.time_format ?? null,
		// The Legal card: where the terms and privacy policy live once the
		// signup page is behind them, and which version this account agreed
		// to. Null when the instance publishes no terms, and the card is not
		// shown. The acceptance is null on accounts the gate never asked
		// (impersonated, demo copies).
		legal: termsVersion()
			? {
					currentVersion: termsVersion()!,
					acceptedVersion: userRecord?.terms_version ?? null,
					acceptedAt: userRecord?.terms_accepted_at ?? null
				}
			: null,
		// The consent CV and document uploads ask for (legal/special-categories.ts),
		// with a way to give it ahead or take it back. Null when not asked.
		specialCategories: await specialCategoriesStatus(user.id)
	};
};

export const actions: Actions = {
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
