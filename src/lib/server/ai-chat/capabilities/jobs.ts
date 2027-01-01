/**
 * The capabilities that change a job.
 */
import { db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { applications, jobs } from '#lib/server/db/schema.ts';
import type { ContextEntity } from '../generation-context';
import {
	applyJobFields,
	applyJobSkills,
	applyJobTexts,
	canEditJob,
	JOB_TEXT_MAX_CHARS,
	JOB_TEXT_TOO_LONG,
	type JobFieldValues,
	validateJobFields
} from '#lib/server/jobs/edit-job.ts';
import type { CapabilityTarget, CapabilityDef } from './types';

/* ------------------------------------------------------------------ *
 * The LLM boundary
 *
 * Two separate jobs, deliberately not fused: the *wire schema* that goes to the
 * provider and must survive conversion to JSON Schema, and the *coercion* that
 * runs on our side afterwards and gets loose model output back to real types.
 * Both live in `field-kinds.ts`, which the profile write layer shares — the
 * reasoning, and why the strict/lenient split exists, is written up there.
 * ------------------------------------------------------------------ */

/**
 * Render current values for the prompt, so the model can propose a diff.
 *
 * Carries its own heading because the block renderer composes it blind: it
 * knows a capability has state to show, not what that state is called. The two
 * capabilities that override this label theirs differently for the same reason.
 */
export function renderCurrent(current: Record<string, unknown>): string {
	const lines = Object.entries(current).map(([key, value]) => {
		const rendered =
			value === null || value === undefined || value === ''
				? '(not set)'
				: Array.isArray(value)
					? value.join(', ')
					: String(value);
		return `  - ${key}: ${rendered}`;
	});
	return `Current values:\n\n${lines.join('\n')}`;
}

/* ------------------------------------------------------------------ *
 * edit_job_details
 * ------------------------------------------------------------------ */

/**
 * What a job and an application are called, wherever one is named.
 *
 * Exported because MCP resolves the same two rows a different way — by an id
 * the agent supplies, against the profile's own scope — and a target's label is
 * shown to the applicant on the approval card. Two spellings of the same row
 * would read as two different rows on the one surface where it matters that
 * they do not.
 */
export function jobLabel(job: { title: string | null; company: string | null }): string {
	return [job.title ?? 'Untitled job', job.company].filter(Boolean).join(' at ');
}

export function applicationLabel(
	job: { title: string | null; company: string | null } | null | undefined
): string {
	return [job?.title ?? 'Application', job?.company].filter(Boolean).join(' at ');
}

/**
 * The job a page is about: itself on /jobs/[id], the attached one on an
 * application page. Returns null for a page with neither.
 */
async function resolveJobTarget(entity: ContextEntity | null): Promise<CapabilityTarget | null> {
	if (!entity) return null;

	const jobId =
		entity.type === 'job'
			? entity.id
			: (
					await db.query.applications.findFirst({
						where: eq(applications.id, entity.id),
						columns: { job_id: true }
					})
				)?.job_id;
	if (!jobId) return null;

	const job = await db.query.jobs.findFirst({
		where: eq(jobs.id, jobId),
		columns: { id: true, title: true, company: true }
	});
	if (!job) return null;

	return { id: job.id, label: jobLabel(job) };
}

async function currentJobFields(target: CapabilityTarget): Promise<Record<string, unknown>> {
	const job = await db.query.jobs.findFirst({
		where: eq(jobs.id, target.id)
	});
	if (!job) return {};
	return {
		title: job.title,
		company: job.company,
		job_poster: job.job_poster,
		office_location: job.office_location,
		source_url: job.source_url,
		date_posted: job.date_posted,
		closes_on: job.closes_on,
		salary_min: job.salary_min,
		salary_max: job.salary_max,
		salary_currency: job.salary_currency,
		salary_period: job.salary_period,
		work_location: job.work_location ?? null,
		job_types: job.job_types ?? null,
		experience_levels: job.experience_levels ?? null
	};
}

export const editJobDetails: CapabilityDef = {
	title: "Edit the job's details",
	resolve: (entity) => resolveJobTarget(entity),
	authorize: (target, actor) => canEditJob(target.id, actor.profileId, actor.isStaff),
	current: currentJobFields,
	fields: {
		title: 'string',
		company: 'string',
		job_poster: 'string',
		office_location: 'string',
		source_url: 'string',
		date_posted: 'string',
		closes_on: 'string',
		salary_min: 'int',
		salary_max: 'int',
		salary_currency: 'string',
		salary_period: 'string',
		work_location: 'stringArray',
		job_types: 'stringArray',
		experience_levels: 'stringArray'
	},
	contract: `You may propose corrections to this job's structured fields.

Field rules, all of which are enforced after you answer:
- "title" is a plain string and can never be empty or null.
- "salary_min" and "salary_max" are whole numbers with no currency symbol, no
  thousands separator and no range in a single field (write 55000, not "55,000"
  or "55-70k"). A range the user states as "75000 to 90000" is TWO fields:
  salary_min 75000 AND salary_max 90000. Sending only one of them leaves the
  other at its old value, which reads as a salary band nobody offered.
- "salary_currency" is a 3-letter code such as EUR, USD, GBP.
- "salary_period" is exactly one of: year, month, week, day, hour, project.
- "date_posted" and "closes_on" (apply-by date): YYYY-MM-DD.
- "work_location" is a JSON array drawn from: remote, hybrid, onsite.
- "job_types" is a JSON array drawn from: full_time, part_time, contract, internship.
- "experience_levels" is a JSON array drawn from: entry, junior, mid, mid_senior,
  senior, lead, principal.
- The three array fields must be JSON arrays of strings even when there is one
  value — ["remote"], not "remote".
- "office_location" is a real place. A working arrangement like "Remote" belongs
  in "work_location" instead. Setting "work_location" to remote does NOT mean
  clearing "office_location" — a remote role can still be attached to an office,
  and the user did not ask you to forget which one.`,
	validate: (fields, current) => {
		const merged = { ...current, ...fields };
		return validateJobFields({
			...(merged as unknown as JobFieldValues),
			title: typeof merged.title === 'string' ? merged.title : ''
		});
	},
	apply: async (target, fields, current) => {
		// applyJobFields is authoritative for every column it writes, so the
		// partial proposal is merged over the current row rather than passed
		// through — otherwise an omitted field would read as "clear it".
		const merged = { ...current, ...fields } as unknown as JobFieldValues;
		await applyJobFields(target.id, merged);
	},

	/**
	 * Put the replaced values back, through the same authoritative write.
	 *
	 * Merged over a fresh read for exactly the reason `apply` is: the before-image
	 * holds only the fields that changed, and applyJobFields writes them all.
	 * Passing it through alone would undo one correction by clearing the
	 * columns nobody touched.
	 *
	 * Ownership is not re-checked here because `revertEdit` has already asked
	 * this capability's own `authorize` — `canEditJob`, against a fresh read. A
	 * job that stopped being this profile's to edit cannot be reverted either,
	 * which is the same answer as for any other write.
	 */
	revert: async (target, previous) => {
		// An empty before-image is a log row this capability cannot read, not a
		// change with nothing in it. Writing the current values back over
		// themselves would report a successful undo and undo nothing.
		if (Object.keys(previous).length === 0) {
			throw new Error('edit_job_details recorded no fields this can put back');
		}
		const merged = { ...(await currentJobFields(target)), ...previous };
		await applyJobFields(target.id, {
			...(merged as unknown as JobFieldValues),
			title: typeof merged.title === 'string' ? merged.title : ''
		});
	}
};

/* ------------------------------------------------------------------ *
 * edit_job_description
 * ------------------------------------------------------------------ */

/**
 * How much of the two long texts the capability block will carry inline before
 * it gives up and points at the job section instead. See `renderState`.
 *
 * 8,000 because the page's own capabilities are never dropped and so have to
 * fit on their own merits: an application page's five measure 11,390, and
 * 19,390 leaves the 22,000 budget a margin rather than spending it. A posting
 * longer than this is rare — the longest on dev is 4,069 — and the fallback is
 * exactly what every turn did before.
 */
const INLINE_TEXT_CHARS = 8000;

export const editJobDescription: CapabilityDef = {
	title: "Rewrite the job's description or company profile",
	resolve: (entity) => resolveJobTarget(entity),
	authorize: (target, actor) => canEditJob(target.id, actor.profileId, actor.isStaff),
	current: async (target) => {
		const job = await db.query.jobs.findFirst({
			where: eq(jobs.id, target.id),
			columns: { job_description: true, company_description: true }
		});
		return {
			job_description: job?.job_description ?? null,
			company_description: job?.company_description ?? null
		};
	},
	// Both long-form texts live on one capability because they are one editing
	// job: the model is shown both in the job block and asked to keep them
	// consistent. With only job_description here, a request to fix the "About the
	// company" section had nowhere to go — the model wrote the company text into
	// the posting instead, then insisted it had removed details that were still
	// sitting in the field it could not reach.
	fields: { job_description: 'string', company_description: 'string' },
	contract: `You may propose replacements for this job's two long-form texts.

- "job_description" — the posting itself.
- "company_description" — the "About the company" blurb.

Each is replaced outright, so send the complete new text as the value, not a
fragment or a diff. Change one or both in the same proposal. Light markdown
renders on the page — bold, lists, headings — so use it where the posting has
structure, and keep the shape of a posting rather than of a report.

Which one holds what matters, and they are edited independently:
- Anything about the ROLE — duties, requirements, pay, hours, process — is
  "job_description".
- Anything about the COMPANY, who they are, who they work with or through, and
  how they relate to other organisations, is "company_description".

If the user asks you to correct something and the outdated text is in the other
field, change THAT field. Rewriting the posting will not fix a stale company
blurb, and saying you have removed something you did not reach is worse than
saying you cannot.

Do not invent requirements, benefits or company details that are not in the
material you have been given. Reordering, re-heading and rewording are in
scope. Every fact the old text carried is in the new one, unless the user asks
for a shorter text: then cut filler (slogans, repetition) but keep every duty,
requirement and condition (pay, hours, location, benefits), and say what you
cut.

When they give you MORE material about the same job — a second posting, what a
recruiter told them — what you send back is the union of the two, not a digest
of them. The character count below is a floor: a merged posting is longer than
the one it replaces. Where the two sources disagree, keep the specific reading,
and say in your reply which one you took and what the other said.

The structured fields — skills, salary, location — were extracted from the OLD
text, so anything your rewrite changes is now stale in them. Correct the ones
you have a capability for, in the same answer; check each one against the new
text rather than only the ones that caught your eye. For the ones you do not
have, say so in your reply: they stay wrong until the job is re-parsed, and the
user is the only one who can decide to do that.`,
	// The texts themselves, next to the instruction that rewrites them — and yes,
	// a second time, because the `job` context source already carries them.
	//
	// This used to be the lengths and a pointer at that block, on the reasoning
	// that paying twice for the same characters is waste. It is waste, and it was
	// still the wrong trade: on a job page the pointer is ~55,000 characters away
	// from the capability, and a model asked to re-emit 4,000 characters it read
	// that long ago reconstructs them instead of copying them. Measured over
	// eleven replays of one real turn — merge a stored posting with a second one
	// pasted into the chat — the pointer form kept the pasted material's facts in
	// 2 of 7 runs and this form in 6 of 7, and only this form ever produced the
	// salary correction the new posting implied.
	//
	// It does not make the rewrite lossless; nothing here does (see
	// ProposalCard's `dropped`, which exists because of that). It moves the
	// median.
	//
	// Above the cap it falls back to the pointer. That is the honest failure: a
	// 10,000-character posting inlined beside an application page's five
	// capabilities is most of `CAPABILITY_PROMPT_BUDGET_CHARS`, and the block
	// that would give way to it is a section the user asked about.
	renderState: (current) => {
		const job = String(current.job_description ?? '');
		const company = String(current.company_description ?? '');
		const lengths = `${job.length} characters of job_description and ${company.length} of company_description`;

		if (job.length + company.length > INLINE_TEXT_CHARS) {
			return `Both are shown in full in the job section above — currently ${lengths}.`;
		}

		return `The two texts as they stand — ${lengths}. Build your replacement from
THESE characters. They are the same ones in the job section above; work from the
copy here, because it is the one you are editing.

--- job_description ---
${job || '(not set)'}
--- end job_description ---

--- company_description ---
${company || '(not set)'}
--- end company_description ---`;
	},
	validate: (fields) => {
		if (
			fields.job_description !== undefined &&
			(typeof fields.job_description !== 'string' || fields.job_description.trim() === '')
		) {
			return { ok: false, error: 'The description cannot be empty' };
		}
		if (
			fields.company_description !== undefined &&
			fields.company_description !== null &&
			typeof fields.company_description !== 'string'
		) {
			return { ok: false, error: 'The company description must be text' };
		}
		for (const text of [fields.job_description, fields.company_description]) {
			if (typeof text === 'string' && text.length > JOB_TEXT_MAX_CHARS) {
				return { ok: false, error: JOB_TEXT_TOO_LONG };
			}
		}
		return { ok: true };
	},
	apply: async (target, fields) => {
		// Only the fields actually proposed — applyJobTexts leaves the rest alone,
		// so rewriting one text never blanks the other.
		await applyJobTexts(target.id, {
			...('job_description' in fields
				? { job_description: fields.job_description as string | null }
				: {}),
			...('company_description' in fields
				? { company_description: fields.company_description as string | null }
				: {})
		});
	},

	/**
	 * The undo this capability exists to have.
	 *
	 * A rewritten posting is the one change on a job that nothing else can put
	 * back: the old text is gone from the row and lives only in the before-image.
	 * Same partial semantics as `apply` — restore the text that was replaced and
	 * leave the other alone.
	 */
	revert: async (target, previous) => {
		const texts = {
			...('job_description' in previous
				? { job_description: previous.job_description as string | null }
				: {}),
			...('company_description' in previous
				? { company_description: previous.company_description as string | null }
				: {})
		};
		if (Object.keys(texts).length === 0) {
			throw new Error('edit_job_description recorded no text this can put back');
		}
		await applyJobTexts(target.id, texts);
	}
};

/* ------------------------------------------------------------------ *
 * edit_job_skills
 * ------------------------------------------------------------------ */

/** Longer than this and the model has written a requirement, not a skill. */
const MAX_SKILL_LENGTH = 80;

/** Well clear of a real posting — the widest on dev lists 17 preferred. */
const MAX_SKILLS = 60;

/**
 * Separate from `edit_job_details` even though both write columns on `jobs`,
 * because the two are not one editing job. Details are thirteen scalars with a
 * taxonomy behind them; these are two free-text lists with whole-list
 * replacement semantics and a re-score attached. Folding them together would
 * mean one prompt contract carrying both sets of rules, and a model that
 * reaches for the salary rules when it is editing skills.
 *
 * It also keeps the blast radius honest: a user asking to fix a skill gets a
 * card that only ever touches skills.
 */
export const editJobSkills: CapabilityDef = {
	title: "Edit the job's required and preferred skills",
	resolve: (entity) => resolveJobTarget(entity),
	authorize: (target, actor) => canEditJob(target.id, actor.profileId, actor.isStaff),
	current: async (target) => {
		const job = await db.query.jobs.findFirst({
			where: eq(jobs.id, target.id),
			columns: { skills_required: true, skills_preferred: true }
		});
		return {
			skills_required: (job?.skills_required as string[] | null) ?? null,
			skills_preferred: (job?.skills_preferred as string[] | null) ?? null
		};
	},
	// Deliberately not `soft_skills` or `responsibilities`, which the parser also
	// extracts: nothing reads them. They are on no page, in no email and in no
	// match score, so exposing them would be asking the model to maintain fields
	// whose only reader would be the next model.
	fields: { skills_required: 'stringArray', skills_preferred: 'stringArray' },
	contract: `You may propose changes to the two skill lists extracted from this
posting.

- "skills_required" — what the posting presents as necessary.
- "skills_preferred" — what it presents as a bonus or a nice-to-have.

Both are JSON arrays of strings, and each is REPLACED WHOLE. There is no way to
say "remove this one": to drop a skill, send the complete list with that skill
left out and every other skill still in it. A list containing only the skill you
meant to remove deletes all the others. Send only the list you are changing —
the one you leave out is untouched.

One skill per entry, named the way the posting names it: "PostgreSQL", not
"experience with PostgreSQL databases" and not "React and Next.js".

These two lists are what this job's match score is computed from, so changing
them re-scores it. Propose a change when the user asks for one, or when they
have just accepted a rewrite of the description that changed which technologies
the role calls for — in that case say so in your reply, because they will not
expect the score to move.

Do not add a skill nobody has mentioned. If the user tells you a skill does not
belong, that is reason enough to remove it — you do not need to find it in the
text first, because the reason it is wrong is usually that the text was wrong.`,
	validate: (fields) => {
		for (const key of ['skills_required', 'skills_preferred'] as const) {
			const value = fields[key];
			// Absent means unchanged and null means clear; both are fine here.
			if (value === undefined || value === null) continue;

			if (!Array.isArray(value)) {
				return { ok: false, error: 'Skills must be a list' };
			}
			if (value.length > MAX_SKILLS) {
				return {
					ok: false,
					error: `That is ${value.length} skills — more than a posting lists`
				};
			}
			const sentence = value.find((s) => String(s).length > MAX_SKILL_LENGTH);
			if (sentence !== undefined) {
				return {
					ok: false,
					error: `"${String(sentence).slice(0, 40)}…" is a requirement, not a skill`
				};
			}
		}
		return { ok: true };
	},
	apply: async (target, fields) => {
		// Only the lists actually proposed. This matters more here than it does for
		// the two texts: each list is written whole, so a list that arrived as
		// "unchanged" and got passed through as null would be silently emptied.
		await applyJobSkills(target.id, {
			...('skills_required' in fields
				? { skills_required: fields.skills_required as string[] | null }
				: {}),
			...('skills_preferred' in fields
				? { skills_preferred: fields.skills_preferred as string[] | null }
				: {})
		});
	},

	/**
	 * Put the replaced list back — and with it the match score, since writing
	 * these columns is what re-scores the job.
	 */
	revert: async (target, previous) => {
		const lists = {
			...('skills_required' in previous
				? { skills_required: previous.skills_required as string[] | null }
				: {}),
			...('skills_preferred' in previous
				? { skills_preferred: previous.skills_preferred as string[] | null }
				: {})
		};
		if (Object.keys(lists).length === 0) {
			throw new Error('edit_job_skills recorded no list this can put back');
		}
		await applyJobSkills(target.id, lists);
	}
};
