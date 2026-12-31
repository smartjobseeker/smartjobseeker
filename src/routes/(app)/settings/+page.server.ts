import type { PageServerLoad } from './$types';
import { requireAuth } from '#lib/server/auth/guards.ts';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { users } from '#lib/server/db/schema.ts';

export const load: PageServerLoad = async (event) => {
	const user = requireAuth(event);

	const userRecord = await db.query.users.findFirst({
		where: eq(users.id, user.id),
		columns: {
			timezone: true,
			time_format: true,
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
		timeFormatRaw: userRecord?.time_format ?? null
	};
};
