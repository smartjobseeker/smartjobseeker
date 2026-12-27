/**
 * Where the desktop app sends someone to connect their computer, in place of
 * making a device key and pasting it. They are signed in here already, or sign
 * in on the way, so the app never sees a password.
 */

import type { Actions, PageServerLoad } from './$types';
import { error, fail, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { requireAuth } from '#lib/server/auth/guards.ts';
import { mustAcceptTerms } from '#lib/server/legal/gate.ts';
import { signDeviceCode } from '#lib/server/device-sign-in/code.ts';
import {
	answerUrl,
	cleanDeviceName,
	readDeviceSignInRequest
} from '#lib/server/device-sign-in/request.ts';

/**
 * Who is answering, for the page and for its form alike: a form action runs
 * before any load, and this route is outside the `(app)` group whose writes
 * the request hook checks.
 */
function whoAnswers(event: RequestEvent) {
	const user = requireAuth(event);
	if (event.locals.adminUser) {
		error(403, 'An admin cannot connect a device to someone else’s account.');
	}
	if (mustAcceptTerms(user, false)) {
		const back = encodeURIComponent(event.url.pathname + event.url.search);
		redirect(302, `/accept-terms?redirect=${back}`);
	}
	return user;
}

export const load: PageServerLoad = (event) => {
	const user = whoAnswers(event);
	const request = readDeviceSignInRequest(event.url.searchParams);
	return { email: user.email, deviceName: request?.name ?? null };
};

export const actions: Actions = {
	/**
	 * Hands the address back to the page instead of redirecting to it: the page
	 * policy's `form-action 'self'` also covers where a form's answer redirects.
	 */
	default: async (event) => {
		const user = whoAnswers(event);
		const request = readDeviceSignInRequest(event.url.searchParams);
		if (!request) return fail(400, { error: 'This link did not come from the desktop app.' });

		const form = await event.request.formData();
		if (form.get('decision') !== 'allow') {
			return { returnTo: answerUrl(request, { error: 'access_denied' }) };
		}
		const name = cleanDeviceName(form.get('name'));
		if (!name) return fail(400, { error: 'Give the device a name.' });

		const code = signDeviceCode({ userId: user.id, name, challenge: request.challenge });
		return { returnTo: answerUrl(request, { code }) };
	}
};
