/**
 * The list of people who asked to be taken out of job postings.
 *
 * Someone named in a posting (a recruiter, a contact) writes to ask that
 * their details go. Whoever handles that enters here what to look for: names,
 * addresses, numbers, and whatever else points at them. From then on every
 * import leaves those details out, and the worker takes them out of what is
 * already stored within a few minutes
 * ($lib/server/jobs/person-removal.ts, apply-removals.ts).
 *
 * The page shows the very details those people asked to have removed, to the
 * admin who has to enter and check them. Opening it is in the record of admin
 * access like every admin page.
 */

import type { Actions, PageServerLoad } from './$types';
import { fail } from '@sveltejs/kit';
import { adminActions, adminLoad } from '#lib/server/auth/guards.ts';
import { previewRemoval } from '#lib/server/jobs/apply-removals.ts';
import { cleanEntry, entryProblem, isEmptyEntry } from '#lib/server/jobs/person-removal.ts';
import { addRemoval, deleteRemoval, listRemovals } from '#lib/server/jobs/posting-removals.ts';

export const load: PageServerLoad = adminLoad(async () => {
	return { removals: await listRemovals() };
});

/** More imported postings than one person's details usually turn up in. */
const MANY_POSTINGS = 20;

/** One value per line, as typed into a text box. */
function lines(value: FormDataEntryValue | null): string[] {
	return String(value ?? '')
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);
}

export const actions: Actions = adminActions({
	add: async (event) => {
		const form = await event.request.formData();
		const typed = {
			names: lines(form.get('names')),
			emails: lines(form.get('emails')),
			phones: lines(form.get('phones')),
			texts: lines(form.get('texts'))
		};
		const note = String(form.get('note') ?? '').trim();
		const values = {
			names: typed.names.join('\n'),
			emails: typed.emails.join('\n'),
			phones: typed.phones.join('\n'),
			texts: typed.texts.join('\n'),
			note
		};

		// Say which lines cannot be used, and take none of them: an entry that
		// silently lost a line would look as if it covered more than it does.
		const problems = [
			...typed.names.map((value) => [value, entryProblem('name', value)] as const),
			...typed.emails.map((value) => [value, entryProblem('email', value)] as const),
			...typed.phones.map((value) => [value, entryProblem('phone', value)] as const),
			...typed.texts.map((value) => [value, entryProblem('text', value)] as const)
		].filter(([, problem]) => problem);
		if (problems.length > 0) {
			return fail(400, {
				error: problems.map(([value, problem]) => `"${value}": ${problem}`).join(' '),
				values
			});
		}

		if (isEmptyEntry(cleanEntry(typed))) {
			return fail(400, { error: 'Enter at least a name, an address, a number or a text.', values });
		}

		// One person's details are in a handful of postings. A value that is in
		// hundreds is a typo or an everyday phrase, and within minutes the worker
		// would take it out of every one of them, with no way back but a backup.
		// So the admin sees the number first, and has to say so again.
		const found = await previewRemoval(typed);
		if (found.postings > MANY_POSTINGS && form.get('anyway') !== 'on') {
			return fail(409, {
				error:
					`This is in ${found.postings} of the ${found.of} imported postings, which is more than ` +
					`one person's details usually are. Check the spelling. If it is right, tick "Add it anyway".`,
				values,
				confirm: true,
				sample: found.sample
			});
		}

		// The admin whose rights are in use, also while an account is open as its user.
		const admin = event.locals.adminUser ?? event.locals.user;
		await addRemoval(typed, { adminUserId: admin?.id ?? null, note });
		return { added: true, found: found.postings };
	},

	remove: async (event) => {
		const id = Number((await event.request.formData()).get('id'));
		if (!Number.isInteger(id)) return fail(400, { error: 'Bad id.' });
		if (!(await deleteRemoval(id))) return fail(404, { error: 'That entry is no longer there.' });
		return { removed: true };
	}
});
