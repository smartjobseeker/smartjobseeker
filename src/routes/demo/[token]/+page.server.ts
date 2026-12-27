import type { Actions, PageServerLoad, RequestEvent } from './$types';
import { redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { demo_links } from '#lib/server/db/schema.ts';
import { provisionDemoUser, resumeDemoUser } from '#lib/server/demo/provision.ts';
import { establishDemoSession } from '#lib/server/demo/session.ts';

/**
 * Public demo entry point. Validates the link, then on first open provisions a
 * fresh demo user (clone template + grant devices + Seeker plan) or on a later
 * open within TTL resumes the same one — auto-logs in and drops the visitor on
 * the overview page. A dead/expired link renders a friendly notice.
 *
 * Someone signed in to another account is asked first, and the button they press
 * posts to the action below: opening an address never swaps a session (SEC-039).
 */
export const load: PageServerLoad = async (event) => {
	const link = await liveLink(event.params.token);
	if (!link) return { expired: true as const };

	const { session } = event.locals;
	if (session) {
		if (session.userId === link.demo_user_id) redirect(303, '/home');
		return { signedInAs: (event.locals.adminUser ?? event.locals.user)?.email ?? null };
	}
	return openDemo(event, link);
};

export const actions: Actions = {
	default: async (event) => {
		const link = await liveLink(event.params.token);
		// The page's own load says that the link is dead.
		if (!link) return;
		return openDemo(event, link);
	}
};

type DemoLink = typeof demo_links.$inferSelect;

async function liveLink(token: string): Promise<DemoLink | null> {
	const link = await db.query.demo_links.findFirst({ where: eq(demo_links.token, token) });
	return link && link.status === 'active' && link.expires_at > new Date() ? link : null;
}

async function openDemo(event: RequestEvent, link: DemoLink) {
	try {
		const creds = link.demo_user_id
			? ((await resumeDemoUser(link)) ?? (await provisionDemoUser(link)))
			: await provisionDemoUser(link);
		await establishDemoSession(event, creds);
	} catch (e) {
		console.error('[demo] provisioning failed:', e);
		return { error: true as const };
	}

	redirect(303, '/home');
}
