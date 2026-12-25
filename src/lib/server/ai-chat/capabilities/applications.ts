/**
 * The capabilities that add an application or change its details.
 */
import { db } from '#lib/server/db/index.ts';
import { and, eq } from 'drizzle-orm';
import { applications } from '#lib/server/db/schema.ts';
import type { ContextEntity } from '../generation-context';
import { getStatusLabel } from '#lib/application-status.ts';
import { createApplication, parseForNewApplication } from '#lib/server/applications/create.ts';
import { listProfileApplications } from '#lib/server/applications/profile-applications.ts';
import {
	leftUnmarkedNote,
	markApplicationTextsSent,
	sentMarksToMake,
	storedSentMarks,
	unmarkApplicationTextsSent
} from '#lib/server/texts/version-marks.ts';
import type { CapabilityTarget, CapabilityActor, CapabilityDef, WriteContext } from './types';
import { applicationLabel } from './jobs';

/* ------------------------------------------------------------------ *
 * edit_application_details
 * ------------------------------------------------------------------ */

/** The application a page is about, or null on a page that is about something else. */
export async function resolveApplicationTarget(
	entity: ContextEntity | null
): Promise<CapabilityTarget | null> {
	if (entity?.type !== 'application') return null;
	const app = await db.query.applications.findFirst({
		where: eq(applications.id, entity.id),
		columns: { id: true },
		with: { job: { columns: { title: true, company: true } } }
	});
	if (!app) return null;
	return { id: app.id, label: applicationLabel(app.job) };
}

/**
 * Applications are profile-scoped, unlike jobs: owning the row is the whole
 * check, and resolveEntity already required it. Asked again anyway — this runs
 * at apply time too, when nothing else has.
 */
export async function ownsApplication(
	target: CapabilityTarget,
	actor: CapabilityActor
): Promise<boolean> {
	const owned = await db.query.applications.findFirst({
		where: and(eq(applications.id, target.id), eq(applications.profile_id, actor.profileId)),
		columns: { id: true }
	});
	return !!owned;
}

/**
 * The one write for an application's three sent-through fields, so the edit and
 * its undo cannot disagree about what "unchanged" means.
 *
 * Authoritative for all three columns, which is why both callers merge over a
 * current read before getting here. Scoped by profile as well as by id: the
 * caller has authorized already, and a write that carries its own scope cannot
 * be reached by a caller that forgot to.
 */
async function writeApplicationDetails(
	applicationId: number,
	profileId: number,
	values: Record<string, unknown>
): Promise<void> {
	await db
		.update(applications)
		.set({
			cv_sent_through: (values.cv_sent_through as string | null) ?? null,
			application_sent_date: (values.application_sent_date as string | null) ?? null,
			application_seen_date: (values.application_seen_date as string | null) ?? null,
			date_updated: new Date()
		})
		.where(and(eq(applications.id, applicationId), eq(applications.profile_id, profileId)));
}

/** The first date it was sent on, when this edit is what gives it one. */
function firstSentDate(
	fields: Record<string, unknown>,
	current: Record<string, unknown>
): string | null {
	const sentOn = fields.application_sent_date;
	return !current.application_sent_date && typeof sentOn === 'string' && sentOn ? sentOn : null;
}

/**
 * What a sent date this write fills in may mark sent. A connected app that sets it
 * with nobody asked leaves the texts only an AI has said anything about; the
 * applicant's own word, here or by approving, is about all of them.
 */
export const sendOptions = (context?: WriteContext) => ({
	keepUndecided: context?.source === 'mcp' && !context.approval
});

const DETAIL_FIELDS = ['cv_sent_through', 'application_sent_date', 'application_seen_date'];

/**
 * Deliberately three fields: where the CV went, when it was sent and when it was seen.
 * Status is not one of them: it writes an `application_status_log` row and
 * drives the pipeline view, so it has its own capability with its own contract
 * rather than riding along in a details edit — see `update_application_status`.
 */
export const editApplicationDetails: CapabilityDef = {
	title: "Edit the application's details",
	resolve: resolveApplicationTarget,
	authorize: ownsApplication,
	current: async (target) => {
		const app = await db.query.applications.findFirst({
			where: eq(applications.id, target.id),
			columns: {
				cv_sent_through: true,
				application_sent_date: true,
				application_seen_date: true
			}
		});
		return {
			cv_sent_through: app?.cv_sent_through ?? null,
			application_sent_date: app?.application_sent_date ?? null,
			application_seen_date: app?.application_seen_date ?? null
		};
	},
	fields: {
		cv_sent_through: 'string',
		application_sent_date: 'string',
		application_seen_date: 'string'
	},
	contract: `You may propose corrections to how and when this application was
sent.

- "cv_sent_through" is free text naming the channel (e.g. "LinkedIn Easy Apply",
  "company website", "referral from Sam").
- "application_sent_date" and "application_seen_date" are YYYY-MM-DD. If the
  user says something relative ("last Tuesday"), resolve it against today's date
  and state the date you used in your reply so they can correct you.

You cannot change the application's status from here — if that is what they
want, tell them to use the status control on the page.`,
	validate: (fields) => {
		for (const key of ['application_sent_date', 'application_seen_date']) {
			const value = fields[key];
			if (value !== undefined && value !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
				return { ok: false, error: `${key} must be a YYYY-MM-DD date` };
			}
		}
		return { ok: true };
	},
	apply: async (target, fields, current, actor, context) => {
		await writeApplicationDetails(target.id, actor.profileId, { ...current, ...fields });
		// The first date it was sent on says its letters and answers went out too.
		const sentOn = firstSentDate(fields, current);
		if (sentOn) await markApplicationTextsSent(target.id, sentOn, sendOptions(context));
	},

	// The replaced values, and what a first sent date marks sent with it: an undo
	// may take back that and nothing the applicant marked.
	beforeImage: async (target, current, _actor, fields, context) => {
		const replaced = Object.fromEntries(
			DETAIL_FIELDS.filter((key) => key in fields).map((key) => [key, current[key]])
		);
		const sentOn = firstSentDate(fields, current);
		return sentOn
			? {
					...replaced,
					sent_marks: await sentMarksToMake(target.id, sentOn, sendOptions(context))
				}
			: replaced;
	},
	guardedKeys: DETAIL_FIELDS,
	waitingRequests: 'merge',
	leftoverNote: (previous) => leftUnmarkedNote(previous.sent_marks),

	/**
	 * Put the replaced values back.
	 *
	 * Merged over a fresh read, like the write it undoes: all three columns are
	 * written together, so a before-image of one would clear the other two.
	 */
	revert: async (target, previous, actor) => {
		if (Object.keys(previous).length === 0) {
			throw new Error('edit_application_details recorded no fields this can put back');
		}
		const current = await editApplicationDetails.current(target, actor);
		await writeApplicationDetails(target.id, actor.profileId, { ...current, ...previous });
		const marks = storedSentMarks(previous.sent_marks);
		if (marks) await unmarkApplicationTextsSent(target.id, marks);
	}
};

/* ------------------------------------------------------------------ *
 * add_application
 * ------------------------------------------------------------------ */

/** How many of the existing applications the model sees, so it makes no second. */
const APPLICATIONS_SHOWN = 30;

/** The trimmed string a field holds, or null — the shape `createApplication` takes. */
function trimmedOrNull(value: unknown): string | null {
	const text = typeof value === 'string' ? value.trim() : '';
	return text === '' ? null : text;
}

/**
 * Start an application, with the manually-created job behind it.
 *
 * ## Why this one creates a job, when the rest of the registry only reaches one
 *
 * Every other entity capability names a row that exists: `jobs` has no owner
 * column, so an id is a global address and `profile-jobs.ts` is what stops an
 * agent walking the table. Creating is not that question. The row this makes is
 * `created_manually`, linked to this profile through `job_importers`, and
 * reachable by exactly the scope that could already read it — so it widens what
 * an agent can make, and not one row of what it can see.
 *
 * The title and the company are the reason the job is made at all. They live on
 * `jobs`, so an application without one renders as a blank line in every list —
 * a fine state to pass through while filling a form in, and a poor one to leave
 * behind from a call that was told the company's name.
 *
 * ## Why it is additive rather than a request
 *
 * The generic grading in `tiers.ts` already answers this: an add replaces
 * nothing. It is worth saying out loud anyway, because an application is a
 * heavier row than a skill — it carries a status, a log, and a place in the
 * pipeline. What makes it safe is that all of that starts empty and the row has
 * a delete button on its own page, so a wrong one costs a click. Nothing here
 * writes over a judgement the applicant made; the burst ceiling still applies,
 * so an agent in a loop fills a review queue rather than the pipeline.
 */
export const addApplication: CapabilityDef = {
	title: 'Add an application',
	// Only where the page is about no single row — the applications list, and
	// every MCP call, which has no page at all. Not offered on a row's own page:
	// an application page is the tightest prompt budget on the site, and "add
	// another application" is not what someone reading one is asking for.
	resolve: async (entity, actor) =>
		entity ? null : { id: actor.profileId, label: 'their applications' },

	authorize: async (target, actor) => target.id === actor.profileId,

	// Not a diff — there is no row yet. What the model needs is what it might
	// duplicate, which is the same question `add_*` asks across the profile half.
	current: async (_target, actor) => {
		const existing = await listProfileApplications(actor.profileId, {
			limit: APPLICATIONS_SHOWN
		});
		return {
			existing: existing.map(
				(row) =>
					`${applicationLabel({ title: row.job_title, company: row.job_company })} — ` +
					`${getStatusLabel(row.status)}`
			)
		};
	},

	// Prefixed, because buildProposalSchema merges every live capability's fields
	// into one object: `title`, `company` and `source_url` are already the job's.
	fields: {
		application_company: 'string',
		application_role: 'string',
		application_source_url: 'string',
		application_job_description: 'string'
	},

	contract: `Start a new application, for a role the applicant has told you they
are going for.

- "application_company" — who they would be working for.
- "application_role" — the job title.
- "application_source_url" — where the posting is, if they gave you one.
- "application_job_description" — the posting text, if they pasted it. Send it
  verbatim; it is stored as given and read for skills, seniority and location, so
  a summary of it makes a worse application than no description at all.

At least one of "application_company" and "application_role" is REQUIRED —
without either, the result is a row nobody can identify in a list.

It always starts at the beginning of the pipeline: applying, Preparing, "Send
application". That is what starting one means, and you cannot set it here. If
they have already sent it, or already heard back, add the application first and
then move it with update_application_status — that tool keeps the history
straight, and this one would not.

Do not add one because a role came up in conversation. A posting they are
reading, a company they are curious about and a job you found for them are none
of them applications. Add one when they say they are applying, or have applied.

Check what they already have before you add: a second application for a role
already there is the mistake this is most likely to make, and one whose company
and title both match an existing application is refused rather than created.
One call per role — two roles at the same company are two applications.`,

	renderState: (current) => {
		const existing = (current.existing as string[] | undefined) ?? [];
		return existing.length > 0
			? `Already on this profile, most recent first. Do not add a second ` +
					`application for one of these:\n\n${existing.map((line) => `  - ${line}`).join('\n')}`
			: 'There are no applications on this profile yet.';
	},

	validate: (fields, current) => {
		const company = trimmedOrNull(fields.application_company);
		const role = trimmedOrNull(fields.application_role);
		if (!company && !role) {
			return {
				ok: false,
				error:
					'An application needs at least a company or a role title — without either it ' +
					'is a blank row in every list.'
			};
		}

		// The same guard the profile adds carry, and for the same reason: a second
		// application for one role is not a card the applicant wants to decline, it
		// is one they have to find and delete.
		const label = applicationLabel({ title: role, company }).trim().toLowerCase();
		const existing = Array.isArray(current.existing) ? (current.existing as string[]) : [];
		const clash = existing.find(
			(entry) => String(entry).split(' — ')[0].trim().toLowerCase() === label
		);
		if (clash) {
			return {
				ok: false,
				error:
					`There is already an application for "${applicationLabel({ title: role, company })}" ` +
					`on this profile (${clash}). Change that one rather than adding a second.`
			};
		}

		return { ok: true };
	},

	apply: async (_target, fields, _current, actor) => {
		const company = trimmedOrNull(fields.application_company);
		const role = trimmedOrNull(fields.application_role);
		const sourceUrl = trimmedOrNull(fields.application_source_url);
		const description = trimmedOrNull(fields.application_job_description);

		// Same enrichment the form gets, and best-effort in the same way: a parse
		// failure leaves the posting stored verbatim rather than blocking the write.
		// `reviewed` stays false, which is the gap-fill semantics this wants — what
		// the agent sent wins, the parser fills what it left out.
		const parsed = description
			? await parseForNewApplication(description, { profileId: actor.profileId, sourceUrl })
			: null;

		const { applicationId } = await createApplication({
			profileId: actor.profileId,
			job: {
				title: role,
				company,
				source_url: sourceUrl,
				job_description: description
			},
			parsed
		});

		// The application, not the profile it was added to — the target this was
		// called with names the profile, which is what to authorize against and the
		// wrong thing to call the change.
		return { id: applicationId, label: applicationLabel({ title: role, company }) };
	}
};
