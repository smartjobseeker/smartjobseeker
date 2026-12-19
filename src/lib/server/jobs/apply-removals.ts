/**
 * Take the people on the removal list out of what is already stored.
 *
 * The imports check every posting on its way in (`currentRemover`, called
 * where a page is captured, by the job writer and by the feed sweep). This is
 * the other half: the postings that were there before the entry was, and the
 * copies of them. It reads the whole list each time and can be run as often
 * as wanted: a second pass finds nothing left. The worker runs it shortly
 * after an entry is added and once a day. The daily run is the net under the
 * rest: a posting that came in during the minutes a process still held the
 * list it had read before, a backup that was put back, a way in that someone
 * adds later and forgets to check.
 *
 * What a pass cleans:
 *
 * - `jobs`: every text of an imported posting (title, company, poster,
 *   location, description, the stored page), with what hangs on it: what the
 *   matcher wrote about it (`job_matches`, `job_match_history`) and the
 *   search vectors of its text (`content_embeddings`), which are deleted and
 *   made again on use. A posting a user typed in themselves is theirs and is
 *   left alone, like everything else users wrote. The shortened description
 *   is dropped and made again from the cleaned text when it is next needed.
 * - `ats_postings`: the feed's copy of a posting, its texts and the board's
 *   own record of it.
 * - `search_tasks`: the last results page a search read, and what was read
 *   out of it.
 * - `ai_chats`: the stored requests and answers of the calls that READ a
 *   posting (`isPostingRead`). A user's own letter or conversation that
 *   quotes a posting is not one of those and is not touched: a pass counts
 *   them, so whoever handles the request knows they exist.
 *
 * What it leaves to its own window: search logs and screenshots, the request
 * text of the other AI calls and the backups, none of which is kept past 30
 * days.
 *
 * Matching is done twice on purpose. The database narrows each table down
 * with one regular expression, and every row it returns is then run through
 * the same code the imports use (`person-removal.ts`), so there is one answer
 * to "is this person named here", and the expression only has to be wide
 * enough. `apply-removals.test.ts` holds the two against each other.
 *
 * No request types in here: the worker runs it.
 */

import { and, eq, gt, inArray, or, sql, type SQL } from 'drizzle-orm';
import { dbDirect as db } from '#lib/server/db/index.ts';
import {
	ai_chats,
	ats_postings,
	content_embeddings,
	job_match_history,
	job_matches,
	job_platforms,
	jobs,
	posting_removals,
	search_tasks
} from '#lib/server/db/schema.ts';
import {
	buildRemover,
	cleanEntry,
	phoneTail,
	redactJson,
	withoutListedPeople,
	type RemovalEntry,
	type Remover
} from './person-removal.ts';
import { forgetCachedRemover } from './posting-removals.ts';

/**
 * The AI calls whose input is an imported page or posting and whose answer is
 * the machine's reading of it: the fields of a posting, a shorter version, a
 * score, which CV lines fit. Their stored request and answer are copies of
 * the posting.
 *
 * Every other call answers with a text that is the user's own (a letter, an
 * answer, a conversation) or reads the user's own record (their messages,
 * their documents), where the people they deal with are theirs to name. A new
 * prompt has to be put on one side or the other:
 * `apply-removals.test.ts` refuses one that is on neither.
 */
export const POSTING_READS: ReadonlySet<string> = new Set([
	'extract_job_data',
	'extract_job_header',
	'extract_job_requirements',
	'split_job_postings',
	'extract_jobs_from_search_page',
	'find_next_page_button',
	'compact_job_description',
	'score_job_match',
	'extract_matched_skills',
	'explain_job_match',
	'tailor_resume_selection'
]);

/**
 * A stored call says which prompt it was since the autumn of 2026
 * (`ai_chats.prompt_key`). Older rows do not, and are told by how their
 * instructions open. The list is closed: nothing written since lacks the
 * label.
 */
const UNLABELLED_READS = [
	'You are a technical recruiter and career advisor. Your task is to evaluate how well a job',
	'You are a strict skill matching assistant.',
	'You are a skill matching assistant.',
	'You are a job vacancy data extraction specialist.',
	'You are analyzing a job search results page',
	'You classify clickable elements on job listing pages.',
	'You are an expert at analyzing HTML to find pagination buttons',
	'You identify the header of one job posting',
	'You shorten one job posting',
	'You help an applicant decide which parts of their EXISTING resume'
];

/** Whether a stored AI call is the machine's reading of a posting. */
export function isPostingRead(call: {
	prompt_key: string | null;
	/** How its instructions open, for a call from before the label existed. */
	opening: string | null;
}): boolean {
	if (call.prompt_key) return POSTING_READS.has(call.prompt_key);
	const opening = call.opening?.trimStart() ?? '';
	return UNLABELLED_READS.some((known) => opening.startsWith(known));
}

export interface RemovalPass {
	/** Imported postings that named someone on the list. */
	jobs: number;
	/** Postings in the feed corpus that did. */
	feedPostings: number;
	/** Copies cleaned: match texts, results pages, the stored readings of a posting. */
	copies: number;
	/** Search vectors dropped, to be made again from the cleaned text. */
	vectors: number;
	/** Users' own AI texts that name someone on the list, counted and left. */
	leftInUsersTexts: number;
	/** A few of the postings, to look at before applying, as they read afterwards. */
	sample: { id: number; title: string | null; company: string | null }[];
}

const PAGE = 100;

// ---------------------------------------------------------------------------
// The expression the database narrows a table down with.
//
// It is deliberately crude: one plain piece of each listed value, and for a
// phone number its digits in order. Postgres reads a few hundred thousand
// long texts with it, and a pattern as careful as the matcher's did not
// finish. Crude is safe as long as it is never narrower than the matcher:
// every row it lets through is checked again in code, and a row it skips is
// a person left in.
// ---------------------------------------------------------------------------

/** Shortest piece worth narrowing by: below this nearly every text holds it. */
const SHORTEST_ANCHOR = 3;

/** What may stand between two digits of a listed phone number, for the database. */
const DIGITS_APART = String.raw`(?:\\u[0-9a-f]{4}|[^0-9])*`;

/**
 * The longest piece of a listed value that the matcher wants exactly as
 * written: letters, digits, dots, underscores and plus signs in a row. The
 * matcher allows for other spacing, accents, apostrophes and hyphens, but not
 * inside such a piece, so a text that holds the value holds the piece.
 *
 * Nothing is asked of what stands around the piece. Asking that "Conti" ends
 * a word keeps every "continue" out, and was tried: Postgres then took longer
 * over the table than the code takes over the rows it saved.
 *
 * Null when no piece is long enough to narrow by.
 */
function anchor(value: string): string | null {
	const pieces = value.match(/[A-Za-z0-9._+]+/g) ?? [];
	const best = pieces.reduce(
		(longest, piece) => (piece.length > longest.length ? piece : longest),
		''
	);
	return best.length >= SHORTEST_ANCHOR ? best.toLowerCase().replace(/[.+]/g, '\\$&') : null;
}

/**
 * One Postgres regular expression that is true for any text holding a listed
 * name, address, number or other text. Null for an empty list. The empty
 * string, which is true for every text, when a listed value has no piece to
 * narrow by (a name in another script, a very short one): then every row is
 * read and checked in code, which is slower and still right.
 */
export function prefilterPattern(entries: Partial<RemovalEntry>[]): string | null {
	const parts = new Set<string>();
	let listed = 0;
	let unanchored = false;
	const narrowBy = (value: string) => {
		listed++;
		const piece = anchor(value);
		if (piece) parts.add(piece);
		else unanchored = true;
	};
	for (const entry of entries.map(cleanEntry)) {
		[...entry.names, ...entry.texts].forEach(narrowBy);
		for (const email of entry.emails) {
			// The two sides of the "@", which itself can be written several ways:
			// whichever has the longer piece.
			const at = email.lastIndexOf('@');
			const [local, domain] = [email.slice(0, at), email.slice(at + 1)];
			narrowBy((anchor(domain)?.length ?? 0) >= (anchor(local)?.length ?? 0) ? domain : local);
		}
		for (const phone of entry.phones) {
			listed++;
			// The digits it is recognised by, with anything but a digit between
			// them. JSON may write a space as a numbered escape (`\u00a0`), whose
			// digits are not the number's.
			parts.add(phoneTail(phone).split('').join(DIGITS_APART));
		}
	}
	if (listed === 0) return null;
	return unanchored ? '' : `(?:${[...parts].join('|')})`;
}

/** `column ~* pattern` for each column, joined with OR. */
function anyMatches(pattern: string, columns: SQL[]): SQL {
	return or(...columns.map((column) => sql`${column} ~* ${pattern}`)) as SQL;
}

/**
 * The named columns of a row with the listed details taken out: only the
 * ones that changed, and how many details went. A text is cleaned as text, a
 * JSON value string by string.
 */
export function cleanedColumns<T extends Record<string, unknown>, K extends keyof T>(
	row: T,
	columns: readonly K[],
	remover: Remover
): { changes: Partial<Pick<T, K>>; removed: number } {
	const changes: Partial<Pick<T, K>> = {};
	let removed = 0;
	for (const column of columns) {
		const value = row[column];
		if (value === null || value === undefined) continue;
		if (typeof value === 'string') {
			const result = remover.redact(value);
			if (result.removed > 0) changes[column] = result.text as T[K];
			removed += result.removed;
		} else {
			const result = redactJson(value, remover);
			if (result.removed > 0) changes[column] = result.value;
			removed += result.removed;
		}
	}
	return { changes, removed };
}

const MATCH_COLUMNS = [
	'reasoning',
	'match_summary',
	'llm_prompt',
	'strengths',
	'gaps',
	'matched_skills',
	'matched_skill_details',
	'adjacent_skills',
	'score_factors'
] as const;

/**
 * What hangs on one cleaned job: what the matcher wrote about it, and the
 * search vectors of its text. Run inside the transaction that cleans the job,
 * so a pass that is cut short leaves a job either as it was or done.
 */
async function cleanJobCopies(
	tx: Pick<typeof db, 'select' | 'update' | 'delete'>,
	jobId: number,
	remover: Remover,
	dryRun: boolean,
	pass: RemovalPass
): Promise<void> {
	const matches = await tx
		.select({
			id: job_matches.id,
			reasoning: job_matches.reasoning,
			match_summary: job_matches.match_summary,
			llm_prompt: job_matches.llm_prompt,
			strengths: job_matches.strengths,
			gaps: job_matches.gaps,
			matched_skills: job_matches.matched_skills,
			matched_skill_details: job_matches.matched_skill_details,
			adjacent_skills: job_matches.adjacent_skills,
			score_factors: job_matches.score_factors
		})
		.from(job_matches)
		.where(eq(job_matches.job_id, jobId));
	for (const row of matches) {
		const { changes, removed } = cleanedColumns(row, MATCH_COLUMNS, remover);
		if (removed === 0) continue;
		pass.copies++;
		if (!dryRun) await tx.update(job_matches).set(changes).where(eq(job_matches.id, row.id));
	}

	const history = await tx
		.select({ id: job_match_history.id, match_summary: job_match_history.match_summary })
		.from(job_match_history)
		.where(eq(job_match_history.job_id, jobId));
	for (const row of history) {
		const { changes, removed } = cleanedColumns(row, ['match_summary'], remover);
		if (removed === 0) continue;
		pass.copies++;
		if (!dryRun) {
			await tx.update(job_match_history).set(changes).where(eq(job_match_history.id, row.id));
		}
	}

	// The vectors hold no text, but they were made from it. Deleted, and made
	// again from the cleaned text the next time a CV is tailored.
	const vectors = and(
		inArray(content_embeddings.unit_type, ['job_query', 'job_line']),
		eq(content_embeddings.unit_id, jobId)
	);
	if (dryRun) {
		const [{ n }] = await tx
			.select({ n: sql<number>`count(*)::int` })
			.from(content_embeddings)
			.where(vectors);
		pass.vectors += n;
	} else {
		pass.vectors += (await tx.delete(content_embeddings).where(vectors)).rowCount ?? 0;
	}
}

async function cleanJobs(
	remover: Remover,
	pattern: string,
	dryRun: boolean,
	pass: RemovalPass
): Promise<void> {
	for (let after = 0; ;) {
		const rows = await db
			.select({
				id: jobs.id,
				title: jobs.title,
				company: jobs.company,
				job_platform_id: jobs.job_platform_id,
				job_poster: jobs.job_poster,
				job_description: jobs.job_description,
				description_compact: jobs.description_compact,
				source_html_stripped: jobs.source_html_stripped,
				company_description: jobs.company_description,
				office_location: jobs.office_location,
				rescrape_message: jobs.rescrape_message,
				responsibilities: jobs.responsibilities
			})
			.from(jobs)
			.where(
				and(
					gt(jobs.id, after),
					// A posting a user typed in is theirs, like the rest of what they wrote.
					eq(jobs.created_manually, false),
					anyMatches(pattern, [
						sql`${jobs.title}`,
						sql`${jobs.company}`,
						sql`${jobs.job_poster}`,
						sql`${jobs.job_description}`,
						sql`${jobs.description_compact}`,
						sql`${jobs.source_html_stripped}`,
						sql`${jobs.company_description}`,
						sql`${jobs.office_location}`,
						sql`${jobs.rescrape_message}`,
						sql`${jobs.responsibilities}::text`
					])
				)
			)
			.orderBy(jobs.id)
			.limit(PAGE);

		for (const row of rows) {
			const posting = withoutListedPeople(row, remover);
			const rest = cleanedColumns(row, ['rescrape_message', 'responsibilities'], remover);
			if (!posting && rest.removed === 0) continue;

			const changes: Partial<typeof jobs.$inferInsert> = { ...posting?.changes, ...rest.changes };
			pass.jobs++;
			if (pass.sample.length < 10) {
				pass.sample.push({
					id: row.id,
					title: changes.title ?? row.title,
					company: changes.company ?? row.company
				});
			}

			if ('job_poster' in changes) {
				// What the import stores for a posting without a poster: the site's
				// own name. The same value, so the next import finds this row again
				// and does not make a second job of the posting.
				changes.job_poster = row.job_platform_id
					? ((
							await db.query.job_platforms.findFirst({
								where: eq(job_platforms.id, row.job_platform_id),
								columns: { name: true }
							})
						)?.name ?? null)
					: null;
			}
			if ('job_description' in changes || 'description_compact' in changes) {
				// Made by a model from the description: dropped, and made again from
				// the cleaned text when a prompt next needs it.
				changes.description_compact = null;
				changes.description_compact_hash = null;
				changes.description_compact_status = null;
			}

			if (dryRun) {
				await cleanJobCopies(db, row.id, remover, true, pass);
				continue;
			}
			await db.transaction(async (tx) => {
				await tx.update(jobs).set(changes).where(eq(jobs.id, row.id));
				await cleanJobCopies(tx, row.id, remover, false, pass);
			});
		}

		if (rows.length < PAGE) break;
		after = rows[rows.length - 1].id;
	}
}

async function cleanFeedPostings(
	remover: Remover,
	pattern: string,
	dryRun: boolean,
	pass: RemovalPass
): Promise<void> {
	for (let after = 0; ;) {
		const rows = await db
			.select({
				id: ats_postings.id,
				title: ats_postings.title,
				company_name: ats_postings.company_name,
				location_text: ats_postings.location_text,
				locations: ats_postings.locations,
				department: ats_postings.department,
				content_text: ats_postings.content_text,
				raw: ats_postings.raw
			})
			.from(ats_postings)
			.where(
				and(
					gt(ats_postings.id, after),
					anyMatches(pattern, [
						sql`${ats_postings.title}`,
						sql`${ats_postings.company_name}`,
						sql`${ats_postings.location_text}`,
						sql`${ats_postings.locations}::text`,
						sql`${ats_postings.department}`,
						sql`${ats_postings.content_text}`,
						sql`${ats_postings.raw}::text`
					])
				)
			)
			.orderBy(ats_postings.id)
			.limit(PAGE);

		for (const row of rows) {
			const { changes, removed } = cleanedColumns(
				row,
				[
					'title',
					'company_name',
					'location_text',
					'locations',
					'department',
					'content_text',
					'raw'
				],
				remover
			);
			if (removed === 0) continue;
			pass.feedPostings++;
			if (!dryRun) await db.update(ats_postings).set(changes).where(eq(ats_postings.id, row.id));
		}

		if (rows.length < PAGE) break;
		after = rows[rows.length - 1].id;
	}
}

/**
 * The last results page each search read, and the list of postings read out
 * of it. The next run compares its page with this one, so both are cleaned
 * the way a newly captured page is.
 */
async function cleanSearchPages(
	remover: Remover,
	pattern: string,
	dryRun: boolean,
	pass: RemovalPass
): Promise<void> {
	const rows = await db
		.select({
			id: search_tasks.id,
			stripped_html: search_tasks.stripped_html,
			extracted_jobs_json: search_tasks.extracted_jobs_json
		})
		.from(search_tasks)
		.where(
			anyMatches(pattern, [
				sql`${search_tasks.stripped_html}`,
				sql`${search_tasks.extracted_jobs_json}`
			])
		);
	for (const row of rows) {
		const { changes, removed } = cleanedColumns(
			row,
			['stripped_html', 'extracted_jobs_json'],
			remover
		);
		if (removed === 0) continue;
		pass.copies++;
		if (!dryRun) await db.update(search_tasks).set(changes).where(eq(search_tasks.id, row.id));
	}
}

/** The stored requests and answers of the AI calls that read a posting. */
async function cleanStoredReads(
	remover: Remover,
	pattern: string,
	dryRun: boolean,
	pass: RemovalPass
): Promise<void> {
	for (let after = 0; ;) {
		const rows = await db
			.select({
				id: ai_chats.id,
				prompt_key: ai_chats.prompt_key,
				opening: sql<string | null>`left(${ai_chats.system_prompt}, 120)`,
				full_prompt: ai_chats.full_prompt,
				response: ai_chats.response,
				context: ai_chats.context
			})
			.from(ai_chats)
			.where(
				and(
					gt(ai_chats.id, after),
					anyMatches(pattern, [
						sql`${ai_chats.response}`,
						sql`${ai_chats.full_prompt}`,
						sql`${ai_chats.context}::text`
					])
				)
			)
			.orderBy(ai_chats.id)
			.limit(PAGE);

		for (const row of rows) {
			const { changes, removed } = cleanedColumns(
				row,
				['full_prompt', 'response', 'context'],
				remover
			);
			if (removed === 0) continue;
			if (!isPostingRead(row)) {
				pass.leftInUsersTexts++;
				continue;
			}
			pass.copies++;
			if (!dryRun) await db.update(ai_chats).set(changes).where(eq(ai_chats.id, row.id));
		}

		if (rows.length < PAGE) break;
		after = rows[rows.length - 1].id;
	}
}

/**
 * Run the whole list over what is stored. With `dryRun` nothing is written:
 * the pass only says what it would change.
 */
export async function applyRemovals(opts: { dryRun?: boolean } = {}): Promise<RemovalPass> {
	const dryRun = opts.dryRun ?? false;
	const pass: RemovalPass = {
		jobs: 0,
		feedPostings: 0,
		copies: 0,
		vectors: 0,
		leftInUsersTexts: 0,
		sample: []
	};

	const entries = await db
		.select({
			id: posting_removals.id,
			names: posting_removals.names,
			emails: posting_removals.emails,
			phones: posting_removals.phones,
			texts: posting_removals.texts
		})
		.from(posting_removals);
	const pattern = prefilterPattern(entries);
	if (!pattern) return pass;
	const remover = buildRemover(entries);

	await cleanJobs(remover, pattern, dryRun, pass);
	await cleanFeedPostings(remover, pattern, dryRun, pass);
	await cleanSearchPages(remover, pattern, dryRun, pass);
	await cleanStoredReads(remover, pattern, dryRun, pass);

	if (!dryRun) {
		// Only the entries this pass ran with: one added while it was running
		// has not been run over what is stored, and stays due.
		await db
			.update(posting_removals)
			.set({ last_applied_at: new Date(), last_changed: pass.jobs + pass.feedPostings })
			.where(
				inArray(
					posting_removals.id,
					entries.map((entry) => entry.id)
				)
			);
		forgetCachedRemover();
	}
	return pass;
}

/**
 * How many imported postings an entry is in, before it is added.
 *
 * For the admin page. One person's details are in a handful of postings, so a
 * large number says the entry is a typo or an everyday phrase, and the pass
 * would take it out of every one of them. It reads the short fields of a
 * posting and not the stored page, so it answers while someone waits: the
 * number is a floor, and the pass finds the rest.
 */
export async function previewRemoval(entry: Partial<RemovalEntry>): Promise<{
	postings: number;
	/** Imported postings in all. */
	of: number;
	sample: RemovalPass['sample'];
}> {
	const [{ of }] = await db
		.select({ of: sql<number>`count(*)::int` })
		.from(jobs)
		.where(eq(jobs.created_manually, false));
	const sample: RemovalPass['sample'] = [];
	let postings = 0;

	const pattern = prefilterPattern([entry]);
	if (pattern === null) return { postings, of, sample };
	const remover = buildRemover([entry]);

	for (let after = 0; ;) {
		const rows = await db
			.select({
				id: jobs.id,
				title: jobs.title,
				company: jobs.company,
				job_poster: jobs.job_poster,
				job_description: jobs.job_description
			})
			.from(jobs)
			.where(
				and(
					gt(jobs.id, after),
					eq(jobs.created_manually, false),
					anyMatches(pattern, [
						sql`${jobs.title}`,
						sql`${jobs.company}`,
						sql`${jobs.job_poster}`,
						sql`${jobs.job_description}`
					])
				)
			)
			.orderBy(jobs.id)
			.limit(PAGE);

		for (const row of rows) {
			const found = withoutListedPeople(row, remover);
			if (!found) continue;
			postings++;
			if (sample.length < 5) {
				sample.push({
					id: row.id,
					title: found.changes.title ?? row.title,
					company: found.changes.company ?? row.company
				});
			}
		}

		if (rows.length < PAGE) break;
		after = rows[rows.length - 1].id;
	}
	return { postings, of, sample };
}

/**
 * Whether a pass is due: an entry that was never run over what is stored, or
 * a day since the last pass. Cheap, for a worker that asks every few minutes.
 */
export async function removalPassDue(now: Date = new Date()): Promise<boolean> {
	const [row] = await db
		.select({
			entries: sql<number>`count(*)::int`,
			never: sql<number>`count(*) filter (where ${posting_removals.last_applied_at} is null)::int`,
			oldest: sql<Date | null>`min(${posting_removals.last_applied_at})`
		})
		.from(posting_removals);
	if (!row || row.entries === 0) return false;
	if (row.never > 0) return true;
	return !row.oldest || now.getTime() - new Date(row.oldest).getTime() >= 24 * 60 * 60 * 1000;
}
