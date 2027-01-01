import type { Actions, PageServerLoad } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { dbDirect as db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { deleteApplication } from '#lib/server/applications/delete.ts';
import { applications, job_matches } from '#lib/server/db/schema.ts';
import {
	appliedDateError,
	applicationStatusError,
	STAGE_COLUMNS,
	writeApplicationStatus,
	writeAppliedDate
} from '#lib/server/applications/status.ts';
import { parseRounds, sameRounds, type InterviewRound } from '#lib/application-status.ts';
import { writeApplicationSnooze } from '#lib/server/applications/snooze.ts';
import { postedToday } from '#lib/application-records.ts';
import { snoozeError } from '#lib/application-snooze.ts';
import { addNoteEntry } from '#lib/server/applications/note-entry.ts';
import { isStaffViewer } from '#lib/server/auth/guards.ts';
import { canEditJobContent } from '#lib/server/jobs/edit-job.ts';
import { normalizeSalaryPeriod } from '#lib/salary/conversion.ts';
import { getSelectedProfileId } from '../../profile/utils';

/** What the job card says beyond the job itself: the skills you have, and whether its text can be added. */
export const load: PageServerLoad = async ({ parent, locals }) => {
	const { application, profileId } = await parent();
	const job = application.job;
	if (!job) return { matchedSkills: null, canEditJob: false };

	const [match, canEditJob] = await Promise.all([
		db.query.job_matches.findFirst({
			where: and(eq(job_matches.job_id, job.id), eq(job_matches.profile_id, profileId)),
			columns: { matched_skills: true }
		}),
		canEditJobContent(job.id, profileId, job.created_manually, isStaffViewer(locals))
	]);

	return { matchedSkills: match?.matched_skills ?? null, canEditJob };
};

export const actions: Actions = {
	updateStatus: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const existing = await db.query.applications.findFirst({
			where: and(eq(applications.id, appId), eq(applications.profile_id, profileId))
		});
		if (!existing) return fail(404, { error: 'Application not found' });

		const formData = await request.formData();
		const status = formData.get('status') as string;
		const step = (formData.get('step') as string)?.trim() || null;
		const description = (formData.get('description') as string)?.trim() || null;

		const problem = applicationStatusError(status);
		if (problem) return fail(400, { error: problem });

		// The editor posts every round as JSON; a quick action posts none, which
		// keeps the ones there (see `StatusChange.rounds`).
		let rounds: InterviewRound[] | undefined;
		const postedRounds = formData.get('rounds');
		if (typeof postedRounds === 'string' && postedRounds !== '') {
			let raw: unknown;
			try {
				raw = JSON.parse(postedRounds);
			} catch {
				return fail(400, { error: 'The rounds could not be read.' });
			}
			const parsed = parseRounds(raw);
			if (!parsed.ok) return fail(400, { error: parsed.error });
			rounds = parsed.rounds;
		}

		// Both sides normalised to "" before comparing. They were not once, and a
		// null step never equalled the empty string the form posts for one, so
		// every re-save of an unchanged form wrote a timeline row.
		const unchanged =
			status === existing.status &&
			(step ?? '') === (existing.status_step ?? '') &&
			(rounds === undefined || sameRounds(rounds, existing.interview_rounds ?? [])) &&
			!description;
		if (unchanged) return { success: true };

		const written = await writeApplicationStatus(
			appId,
			profileId,
			{ status, step, rounds, description },
			// The editor is the one caller that may still be correcting the entry
			// the New Application form made a minute ago, rather than recording a
			// move — see the option's own note.
			{
				collapseInitialEntry: true,
				clearAppliedDate: true,
				today: postedToday(formData.get('today'))
			}
		);
		if (!written) return fail(404, { error: 'Application not found' });

		return { success: true };
	},

	/** Put right the day they applied, which "Done" with sending it fills in as today. */
	updateAppliedDate: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const on = ((await request.formData()).get('applied_on') as string) ?? '';
		const problem = appliedDateError(on);
		if (problem) return fail(400, { error: problem });

		const written = await writeAppliedDate(appId, profileId, on);
		if (!written) return fail(404, { error: 'Application not found' });

		return { success: true };
	},

	/**
	 * Pause or resume. The list has the presets; this is the one that takes an
	 * arbitrary date and a reason, and an empty `until` is how you resume —
	 * "no date" and "not paused" are the same state in the column.
	 */
	updateSnooze: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const formData = await request.formData();
		const until = ((formData.get('until') as string) ?? '').trim();
		const reason = ((formData.get('reason') as string) ?? '').trim() || null;

		if (until) {
			const problem = snoozeError(until);
			if (problem) return fail(400, { error: problem });
		}

		const written = await writeApplicationSnooze(appId, profileId, {
			until: until || null,
			reason
		});
		if (!written) return fail(404, { error: 'Application not found' });

		return { success: true };
	},

	/**
	 * A note from the Key facts card. It used to be pushed onto a list on the
	 * application, which nothing but this page ever read; it goes on the timeline
	 * now, so the facts, the assistant and the letters see it. Migration 0063 moved
	 * the notes already in that list onto the timeline too, and dropped it.
	 */
	addNote: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const existing = await db.query.applications.findFirst({
			where: and(eq(applications.id, appId), eq(applications.profile_id, profileId)),
			columns: { id: true, ...STAGE_COLUMNS }
		});
		if (!existing) return fail(404, { error: 'Application not found' });

		const formData = await request.formData();
		const text = (formData.get('text') as string)?.trim();
		if (!text) return fail(400, { error: 'Note text is required' });

		await addNoteEntry(existing, profileId, text);
		return { success: true };
	},

	/**
	 * "Not right?" on a key fact. The fact cannot be edited where it stands: the
	 * card is rebuilt from the entries on every change, so an edit would revert on
	 * the next one. What is right goes on the timeline as the applicant's note,
	 * naming the fact and what it said, and the rebuild reads the note as
	 * overriding the entry it came from.
	 */
	correctFact: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const existing = await db.query.applications.findFirst({
			where: and(eq(applications.id, appId), eq(applications.profile_id, profileId)),
			columns: { id: true, ...STAGE_COLUMNS }
		});
		if (!existing) return fail(404, { error: 'Application not found' });

		const formData = await request.formData();
		const label = ((formData.get('label') as string) ?? '').trim().slice(0, 120);
		const was = ((formData.get('value') as string) ?? '').trim().slice(0, 600);
		const text = ((formData.get('text') as string) ?? '').trim();
		if (!label || !text) return fail(400, { error: 'Say what is right' });

		await addNoteEntry(
			existing,
			profileId,
			`Correction to "${label}": ${text}` +
				(was ? `\n\nThis replaces what was picked out before: ${was}` : ''),
			`Correction: ${label}`
		);
		return { success: true };
	},

	/**
	 * What they offered or agreed on, put right: another amount, or none at all.
	 *
	 * The offer is read out of the activity entries and read again whenever one
	 * changes, so what is right goes there, as the applicant's own note, which
	 * the reader puts above the documents. It is set here as well: the amount
	 * they just typed has to be the one they see, also when the model was down
	 * or read the note another way.
	 */
	correctPay: async ({ request, locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		const own = and(eq(applications.id, appId), eq(applications.profile_id, profileId));
		const columns = { id: true, offer_terms: true, ...STAGE_COLUMNS } as const;
		const existing = await db.query.applications.findFirst({ where: own, columns });
		if (!existing) return fail(404, { error: 'Application not found' });

		const formData = await request.formData();
		const accepted = existing.status === 'accepted';
		const title = accepted ? 'Correction: agreed pay' : 'Correction: offered pay';

		if (formData.get('none')) {
			await addNoteEntry(
				existing,
				profileId,
				accepted
					? 'Correction: no pay has been agreed for this job. Any amount named in the other entries is not an agreement or an offer, so there is no offer.'
					: 'Correction: they have not made an offer for this job. Any amount named in the other entries is not an offer.',
				title
			);
			await db.update(applications).set({ offer_terms: null }).where(own);
			return { success: true };
		}

		const amount = parseFloat((formData.get('amount') as string) ?? '');
		const currency = ((formData.get('currency') as string) ?? '').trim().toUpperCase();
		const period = normalizeSalaryPeriod(formData.get('period') as string);
		if (!(amount > 0) || !/^[A-Z]{3}$/.test(currency) || !period) {
			return fail(400, { error: 'Fill in the amount, the currency and the period' });
		}

		const pay =
			period === 'project'
				? `a fixed price of ${amount} ${currency}`
				: `${amount} ${currency} gross per ${period}`;
		await addNoteEntry(
			existing,
			profileId,
			`Correction: the pay ${accepted ? 'agreed' : 'offered'} for this job is ${pay}. This is the offer as it stands and replaces any other amount in the other entries.`,
			title
		);
		// Read again: the note's own pass may have just rewritten the other terms.
		const now = await db.query.applications.findFirst({ where: own, columns });
		await db
			.update(applications)
			.set({
				offer_terms: {
					bonus: null,
					equity: null,
					start_date: null,
					respond_by: null,
					notes: null,
					...(now?.offer_terms ?? existing.offer_terms),
					base: amount,
					currency,
					period
				}
			})
			.where(own);
		return { success: true };
	},

	delete: async ({ locals, cookies, params }) => {
		const user = locals.user;
		if (!user) return fail(401, { error: 'Not authenticated' });

		const profileId = await getSelectedProfileId(cookies, user.id);
		if (!profileId) return fail(400, { error: 'No profile selected' });

		const appId = parseInt(params.id);
		if (isNaN(appId)) return fail(400, { error: 'Invalid application ID' });

		if (!(await deleteApplication(appId, profileId))) {
			return fail(404, { error: 'Application not found' });
		}

		redirect(303, '/applications/active');
	}
};
