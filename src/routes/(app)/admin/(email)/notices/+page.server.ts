import type { Actions, PageServerLoad } from './$types';
import { fail } from '@sveltejs/kit';
import { adminActions, adminLoad } from '#lib/server/auth/guards.ts';
import {
	noticeState,
	putLive,
	saveNoticeText,
	sendTest,
	sendToEveryone,
	type NoticeText,
	type Outcome
} from '#lib/server/email/notice-delivery.ts';
import { readNotices } from '#lib/server/legal/notices.ts';

export const load: PageServerLoad = adminLoad(async ({ locals }) => ({
	notices: await Promise.all(readNotices().map((notice) => noticeState(notice, locals.user!.id)))
}));

/** The text as it stands on the page, or null when the page shows it without fields. */
function readText(form: FormData): NoticeText | null {
	const field = (name: string) => String(form.get(name) ?? '');
	if (!form.has('subject')) return null;
	return {
		subject: field('subject'),
		text: field('text'),
		appTitle: field('appTitle'),
		appMessage: field('appMessage')
	};
}

/**
 * Every button first keeps the text it was pressed under: what goes out is what
 * was on the screen. `run` is what the button is for.
 */
function button(
	done: string,
	run: (
		key: string,
		admin: { id: string; email: string },
		text: NoticeText | null
	) => Promise<Outcome>
) {
	return async ({ request, locals }: { request: Request; locals: App.Locals }) => {
		const form = await request.formData();
		const key = String(form.get('key') ?? '');
		const refused = (error: string) => fail(400, { key, error });
		// It would go out in the name of the account that is being looked at.
		if (locals.adminUser) return refused('Go back to your own account first.');

		const text = readText(form);
		if (text) {
			const saved = await saveNoticeText(key, text);
			if (!saved.ok) return refused(saved.error);
		}
		try {
			const result = await run(key, { id: locals.user!.id, email: locals.user!.email }, text);
			return result.ok ? { key, done } : refused(result.error);
		} catch (e) {
			return fail(502, { key, error: e instanceof Error ? e.message : 'It did not work.' });
		}
	};
}

export const actions: Actions = adminActions({
	save: button('Saved.', async () => ({ ok: true })),
	test: button('Sent to your own address.', (key, admin) => sendTest(key, admin)),
	send: button('', async (key, admin, text) => {
		const { finished: _finished, ...outcome } = await sendToEveryone(key, admin.id, text);
		return outcome as Outcome;
	}),
	live: button('', (key, admin) => putLive(key, admin.id))
});
