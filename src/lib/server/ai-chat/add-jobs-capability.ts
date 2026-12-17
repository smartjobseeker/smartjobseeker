/**
 * add_jobs: bring job postings in from text or a file, for an agent reading
 * the applicant's mail (phase 4 of sjs-ops planning/ADD-JOBS-BY-HAND.md).
 *
 * The add page's flow without the page. The postings are found the way the
 * page finds them (`jobs/find-postings.ts`); a spreadsheet's columns are taken
 * as guessed, since nobody is there to say which is which; each posting is
 * extracted and written under one batch id (`addFoundPostings`), so the whole
 * upload is taken back on its batch page, the one the page goes to after an
 * add.
 *
 * ## Why it is applied at once
 *
 * Additive, like `add_application`: it writes over nothing, the jobs it adds
 * are visible to this profile alone, and the batch page takes all of them back
 * in one click. One call is one write for the burst ceiling, however many jobs
 * it adds; the cap of fifty per call is what bounds it.
 *
 * MCP only. In the chat a person who wants a posting added has the Add Jobs
 * page one click away, which shows them what was read before anything is
 * written; nothing here offers it in a route scope.
 */

import type { CapabilityDef, CapabilityTarget } from './capabilities';
import { ApplyRefusal } from './apply-refusal';
import {
	findPostingsInFile,
	findPostingsInText,
	FindPostingsError,
	MAX_TEXT_CHARS,
	type Found
} from '#lib/server/jobs/find-postings.ts';
import { dropJobUpload, readJobUpload } from '#lib/server/jobs/job-uploads.ts';
import { addFoundPostings, type FoundPostingsAdded } from '#lib/server/jobs/add-job-batch.ts';
import { guessColumnRoles, mappingProblem, postingsFromTable } from '#lib/job-table.ts';
import { MAX_POSTINGS, type FoundPosting } from '#lib/found-postings.ts';
import { getEnv } from '#lib/tools/get-env.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NOT_A_POSTING =
	'That does not read as a job posting, so nothing was added. Send the posting ' +
	'itself: its title, the company and what the work is.';

/** Where a person adds jobs by hand, and maps a sheet's columns themselves. */
const ADD_PAGE = '/jobs/import/add';

/** The address a person opens, as the other links an agent is given are. */
function appUrl(path: string): string {
	return `${getEnv('SJS_APP_URL_HOST', 'http://localhost:5173').replace(/\/$/, '')}${path}`;
}

function text(value: unknown): string | null {
	const s = typeof value === 'string' ? value.trim() : '';
	return s === '' ? null : s;
}

/** "Data Engineer at Acme Corp", or whichever half is known. */
function jobName(title: string | null, company: string | null): string {
	if (title && company) return `${title} at ${company}`;
	return title ?? company ?? 'a job with no title';
}

/** The postings found, as a list to add, or the reason there are none. */
function postingsOf(found: Found): { postings: FoundPosting[]; dropped: number } {
	if (found.how === 'table') {
		const { columns, rows } = found.table;
		const roles = guessColumnRoles(columns, rows);
		if (mappingProblem(roles)) {
			throw new ApplyRefusal(
				`No column of that sheet reads as the job title or the description ` +
					`(its columns: ${columns.map((c) => `"${c}"`).join(', ')}). Rename the ` +
					`one holding the title to "Title" and upload it again, or tell them to ` +
					`add it on their Add Jobs page (${ADD_PAGE}), where they say which ` +
					`column is which. Nothing was added.`
			);
		}
		const all = postingsFromTable(found.table, roles);
		return {
			postings: all.slice(0, MAX_POSTINGS),
			dropped: Math.max(0, all.length - MAX_POSTINGS) + found.table.dropped
		};
	}
	if (found.how === 'none') {
		throw new ApplyRefusal(NOT_A_POSTING);
	}
	return { postings: found.postings, dropped: found.dropped };
}

/** What the agent is told, and the changes feed shows, about one call. */
function report(result: FoundPostingsAdded, dropped: number): string {
	const lines: string[] = [];
	lines.push(
		`Added ${result.added.length} ${result.added.length === 1 ? 'job' : 'jobs'}:`,
		...result.added.map((job) => `- [${job.id}] ${jobName(job.title, job.company)}`)
	);
	if (result.held.length > 0) {
		lines.push(
			`Skipped ${result.held.length} already on their jobs list:`,
			...result.held.map((h) => `- ${jobName(h.title, h.company)} (job ${h.job.id}, already there)`)
		);
	}
	if (result.untitled > 0) {
		lines.push(
			`${result.untitled} did not read as ${result.untitled === 1 ? 'a job posting' : 'job postings'} ` +
				`(no title and no company in ${result.untitled === 1 ? 'it' : 'them'}) and ` +
				`${result.untitled === 1 ? 'was' : 'were'} left out.`
		);
	}
	if (result.unread > 0) {
		lines.push(
			`${result.unread} could not be read, so ${result.unread === 1 ? 'it was' : 'they were'} ` +
				`added with the text alone and will score on that.`
		);
	}
	if (dropped > 0) {
		lines.push(
			`${dropped} more ${dropped === 1 ? 'was' : 'were'} found past the ${MAX_POSTINGS} one ` +
				`call adds, and left out: send ${dropped === 1 ? 'it' : 'them'} in another call.`
		);
	}
	return lines.join('\n');
}

export const addJobs: CapabilityDef = {
	title: 'Add jobs',

	// The jobs list is about no single row, and neither is an MCP call.
	resolve: async (entity, actor) => (entity ? null : { id: actor.profileId, label: 'their jobs' }),

	authorize: async (target, actor) => target.id === actor.profileId,

	// Nothing to diff and nothing to show: a posting already held is found and
	// skipped when it is written, which is the only time it can be known.
	current: async () => ({}),

	fields: {
		jobs_text: 'string',
		jobs_upload_id: 'string'
	},

	contract: `Add job postings to their jobs list, where each is matched against
their profile and scored like a job their searches found. For postings that
reached them some other way: a recruiter's mail, an agency's list of
assignments, a careers page.

Send ONE of:
- "jobs_text": the text, verbatim. A mail listing several roles is fine:
  it is split into postings. Do not summarise it; skills, rates and
  location are read out of the wording, and a summary loses them.
- "jobs_upload_id": a file uploaded with request_jobs_upload, for anything
  you hold as a file: a spreadsheet (CSV, TSV, XLSX), a PDF or Word
  document, a mail (.eml), a saved web page or JSON.

Up to ${MAX_POSTINGS} postings per call. A posting already on their jobs list
(same link, or same title at the same company) is skipped and named in the
reply. Reading the postings is charged to their credits like any other
model call, and takes a while for a long list.

Add them when they ask you to, or when bringing in job leads is what they
set you to do. A role mentioned in passing is not a lead. Tell them what was
added and give them the link from the reply, where they can look the jobs
over and take the whole upload back.`,

	renderState: () => '',

	validate: (fields) => {
		const body = text(fields.jobs_text);
		const upload = text(fields.jobs_upload_id);
		if (!body && !upload) {
			return { ok: false, error: 'Send the postings as "jobs_text", or a "jobs_upload_id".' };
		}
		if (body && upload) {
			return {
				ok: false,
				error: 'Send "jobs_text" or "jobs_upload_id", not both: one call reads one of them.'
			};
		}
		if (upload && !UUID.test(upload)) {
			return {
				ok: false,
				error:
					'"jobs_upload_id" is the upload_id the upload answered with, a uuid. ' +
					'Get one with request_jobs_upload.'
			};
		}
		if (body && body.length > MAX_TEXT_CHARS) {
			return {
				ok: false,
				error:
					`That text is over ${MAX_TEXT_CHARS} characters. Send it in parts, or as ` +
					`a file through request_jobs_upload.`
			};
		}
		return { ok: true };
	},

	apply: async (_target, fields, _current, actor) => {
		const body = text(fields.jobs_text);
		const uploadId = text(fields.jobs_upload_id);

		let found: Found;
		try {
			if (uploadId) {
				const upload = await readJobUpload(actor.profileId, uploadId);
				if (!upload) {
					throw new ApplyRefusal(
						`There is no upload "${uploadId}" waiting for this profile. It may have been ` +
							`added already (an upload is read once), or be more than a day old. ` +
							`Upload the file again with request_jobs_upload.`
					);
				}
				found = await findPostingsInFile(upload.filename, upload.bytes, actor.profileId);
			} else {
				found = await findPostingsInText(body ?? '', actor.profileId);
			}
		} catch (err) {
			if (err instanceof FindPostingsError) {
				throw new ApplyRefusal(`${err.message} Nothing was added.`);
			}
			throw err;
		}

		const { postings, dropped } = postingsOf(found);
		if (postings.length === 0) {
			throw new ApplyRefusal('No job postings were found in that, so nothing was added.');
		}

		const result = await addFoundPostings(actor.profileId, postings);
		// Read once: the same upload named again would add its jobs again.
		if (uploadId) await dropJobUpload(actor.profileId, uploadId);

		const first = result.added[0];
		if (!first || !result.batchId) {
			throw new ApplyRefusal(
				result.held.length > 0
					? `Nothing was added: every posting in that is already on their jobs list.\n` +
							report(result, dropped)
					: NOT_A_POSTING
			);
		}

		// The list, not a job: the result's first line reads "Recorded on" it,
		// and the report under that names every job.
		return {
			id: first.id,
			label: 'their jobs list',
			path: `${ADD_PAGE}/${result.batchId}`,
			report: report(result, dropped)
		} satisfies CapabilityTarget;
	},

	// Unindented list lines: the result's renderer folds the first double space
	// it finds, which took one indent off one line.
	appliedNote: (target) =>
		`${target.report ?? ''}\n\nThey are on their jobs list now, and are being scored against ` +
		`their profile. Give them this link, where they can look the jobs over and take the ` +
		`whole upload back: ${appUrl(target.path ?? ADD_PAGE)}`,

	applicantNote: async (target) =>
		target.path
			? `Added from one upload. You can look them over, and take the whole upload back, at ${target.path}.`
			: 'Added to your jobs list.'
};
