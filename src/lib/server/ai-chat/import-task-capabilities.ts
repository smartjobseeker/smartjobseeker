/**
 * Import tasks, set up by an agent (sjs-ops planning/IMPORT-TASKS-MCP.md).
 *
 * - `add_import_task` makes a task that is paused and has no schedule. It
 *   replaces nothing and does nothing until the applicant starts it, so it is
 *   Tier 1 like any add. Its undo deletes the task while that is still so.
 * - `edit_import_task` changes what a task searches for, or pauses it. A task
 *   that is paused, on no schedule and has never run is a draft, and changing
 *   one is direct. So is a call that only pauses. Any other change is to a
 *   search the applicant has already let run, and waits for them.
 *
 * What neither can do is the point of both: no field starts a task or puts one
 * on a schedule, so no run follows from a write nobody approved. And no field
 * takes a web address: a browser signed in as the applicant opens whatever a
 * task says, so an agent picks from the listed sites (`sitesOffered`) and never
 * names one. The rules about a task itself are `import-tasks/`, which the task
 * form and page go through too.
 *
 * Only over MCP: in the app this is the task form and the task's page.
 */
import {
	defaultValueKey,
	normalizeFilters,
	SEARCH_FILTER_DEFINITIONS,
	SEARCH_FILTER_NAMES,
	type SearchFilterName,
	type SearchFilterValue
} from '#lib/job-platforms/search-filters.ts';
import { PLATFORM_PAUSED } from '#lib/job-platforms/taxonomy.ts';
import { defaultLoginMode } from '#lib/import-tasks/sign-in.ts';
import {
	REMOTE_WORD,
	type TaskWhere,
	whereNames,
	whereOf,
	type Where
} from '#lib/import-tasks/where.ts';
import type { PreferredPlace } from '#lib/data/places.ts';
import { config } from '#lib/server/config.ts';
import { createImportTask } from '#lib/server/import-tasks/create-task.ts';
import { sitesOffered } from '#lib/server/import-tasks/sites-offered.ts';
import {
	deleteDraftTask,
	importTaskUser,
	readTaskToEdit,
	type TaskToEdit
} from '#lib/server/import-tasks/task-to-edit.ts';
import { type ImportTaskChanges, updateImportTask } from '#lib/server/import-tasks/update-task.ts';
import { absoluteUrl } from '#lib/server/mcp/call/result.ts';
import { resolvePlaceText } from '#lib/server/places.ts';
import { getPreferredDevice } from '#lib/server/sjs-browser-status.ts';
import type { FieldKind } from '#lib/server/utils/field-kinds.ts';
import { ApplyRefusal } from './apply-refusal';
import type { CapabilityActor, CapabilityDef, ProposedChange } from './capabilities';
import { renderValue } from './field-changes';

export type ImportTaskCapability = 'add_import_task' | 'edit_import_task';

export const IMPORT_TASK_CAPABILITY_NAMES: ImportTaskCapability[] = [
	'add_import_task',
	'edit_import_task'
];

export function isImportTaskCapability(name: string): name is ImportTaskCapability {
	return (IMPORT_TASK_CAPABILITY_NAMES as string[]).includes(name);
}

/** The list the tasks are on. */
export const IMPORT_TASKS_PAGE = { name: 'Import Tasks', path: '/jobs/import/tasks' };

export const importTaskPath = (id: number) => `${IMPORT_TASKS_PAGE.path}/${id}`;

const SITE = 'import.platform_id';
const KEYWORDS = 'import.keywords';
const PLACES = 'import.places';
const REMOTE = 'import.remote_anywhere';
const NOTE = 'import.note';
const MAX_JOBS = 'import.max_jobs';
const PAUSED = 'import.paused';
const filterField = (name: SearchFilterName) => `import.${name}`;

/** One value each, as in the task form. The rest take several. */
const SINGLE: SearchFilterName[] = ['sort_by', 'time_posted'];

const SEARCH_FIELDS: Record<string, FieldKind> = {
	[KEYWORDS]: 'string',
	[PLACES]: 'stringArray',
	[REMOTE]: 'boolean',
	...Object.fromEntries(
		SEARCH_FILTER_NAMES.map((name) => [
			filterField(name),
			SINGLE.includes(name) ? 'string' : 'stringArray'
		])
	),
	[MAX_JOBS]: 'int',
	[NOTE]: 'string'
};

const LABELS: Record<string, string> = {
	[SITE]: 'Job site',
	[KEYWORDS]: 'Keywords',
	[PLACES]: 'Where',
	[REMOTE]: 'Remote from any country',
	[MAX_JOBS]: 'Most jobs per run',
	[NOTE]: 'Note',
	[PAUSED]: 'Paused',
	...Object.fromEntries(
		SEARCH_FILTER_NAMES.map((name) => [filterField(name), SEARCH_FILTER_DEFINITIONS[name].label])
	)
};

const TEXT_MAX = 500;
/** What a run reads at the most, whatever its task says. */
const JOBS_MAX = 100;
const PLACES_MAX = 20;

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim()) || null;

function list(value: unknown): string[] {
	const values = Array.isArray(value) ? value : value ? [value] : [];
	return values.map((v) => String(v).trim()).filter(Boolean);
}

/** The value keys a filter field asks for, less the one that means "do not filter". */
const wanted = (name: SearchFilterName, value: unknown) =>
	list(value).filter((key) => key !== defaultValueKey(name));

/** The site as far as a search on it goes. */
interface SearchedSite {
	name: string;
	fetch_mode: string;
	search_page_url: string | null;
}

const isFeed = (site: { fetch_mode: string } | null | undefined) => site?.fetch_mode === 'feed';

/** What is wrong with the search that was sent, for this site. Null when nothing is. */
function searchProblem(
	fields: Record<string, unknown>,
	site: SearchedSite | null,
	/** The task opens an address the applicant gave, so no search form is filled in. */
	ownAddress: boolean
): string | null {
	for (const name of SEARCH_FILTER_NAMES) {
		const { values } = SEARCH_FILTER_DEFINITIONS[name];
		const unknown = list(fields[filterField(name)]).filter((key) => !Object.hasOwn(values, key));
		if (unknown.length > 0) {
			return (
				`${filterField(name)}: ${unknown.map((key) => `"${key}"`).join(', ')} is not an ` +
				`option. Use: ${Object.keys(values).join(', ')}.`
			);
		}
	}
	for (const field of [KEYWORDS, NOTE]) {
		if ((text(fields[field])?.length ?? 0) > TEXT_MAX) {
			return `${field} is over ${TEXT_MAX} characters.`;
		}
	}
	const most = fields[MAX_JOBS];
	if (most !== undefined && most !== null && !(Number(most) >= 1 && Number(most) <= JOBS_MAX)) {
		return `${MAX_JOBS} is a number from 1 to ${JOBS_MAX}.`;
	}

	const places = list(fields[PLACES]);
	if (places.some((place) => REMOTE_WORD.test(place))) {
		return (
			`"Remote" is not a place. For remote work send ${filterField('work_location')} with ` +
			`"remote"${isFeed(site) ? `, and ${REMOTE} for postings from any country` : ''}.`
		);
	}
	if (places.length > PLACES_MAX) return `${PLACES} takes at most ${PLACES_MAX} places.`;

	if (isFeed(site)) return null;
	if (places.length > 1) {
		return (
			`${site?.name ?? 'This site'} has one location box, so a task there takes one place. ` +
			`Make a task per place, or name the country.`
		);
	}
	if (fields[REMOTE] === true) {
		return (
			`${REMOTE} is only for a site of the kind "feed". Here, send ` +
			`${filterField('work_location')} with "remote".`
		);
	}
	const typed = text(fields[KEYWORDS]) !== null || places.length > 0;
	if (typed && ownAddress) {
		return (
			`This task opens an address the applicant gave and reads what is there, so keywords and ` +
			`places change nothing. They change the address on the task's page.`
		);
	}
	if (typed && site && !site.search_page_url) {
		return (
			`${site.name} has no search to fill in: an import reads the jobs it lists. Leave out ` +
			`the keywords and places.`
		);
	}
	return null;
}

/**
 * The names sent, as places. One the task already has keeps its stored place.
 * A browser task may keep a name that is no known place as text, which goes into
 * the site's own box. A feed looks jobs up by country, and with a name it cannot
 * read it would search every country, so there it is refused.
 */
async function findWhere(names: string[], feed: boolean, now: Where): Promise<Where> {
	const known = new Map(now.places.map((place) => [place.label.toLowerCase(), place]));
	const places: PreferredPlace[] = [];
	for (const name of names) {
		const found = known.has(name.toLowerCase())
			? { place: known.get(name.toLowerCase())!, candidates: [] }
			: await resolvePlaceText(name);
		if (!found.place) {
			if (!feed) return { places: [], text: name, remote: now.remote };
			const near = found.candidates.map((place) => `"${place.label}"`).join(', ');
			throw new ApplyRefusal(
				`${PLACES}: "${name}" is not one place we know. ` +
					(near ? `Did you mean ${near}? ` : 'Write it as "City, Country". ') +
					`Nothing was written.`
			);
		}
		if (!places.some((place) => place.id === found.place!.id)) places.push(found.place);
	}
	return { places, text: null, remote: now.remote };
}

const NOWHERE: Where = { places: [], text: null, remote: false };

/** The where a write leaves behind. */
async function whereAfter(
	fields: Record<string, unknown>,
	feed: boolean,
	now: Where
): Promise<Where> {
	const where = PLACES in fields ? await findWhere(list(fields[PLACES]), feed, now) : now;
	return REMOTE in fields ? { ...where, remote: fields[REMOTE] === true } : where;
}

/** The task's filters with the ones that were sent in place of what it had. */
function filtersAfter(raw: unknown, fields: Record<string, unknown>) {
	const now = normalizeFilters(raw as Record<string, unknown>);
	const after: Record<string, SearchFilterValue> = {};
	for (const name of SEARCH_FILTER_NAMES) {
		const field = filterField(name);
		const keys = wanted(name, field in fields ? fields[field] : now[name]);
		if (keys.length > 0) after[name] = SINGLE.includes(name) ? keys[0] : keys;
	}
	return after;
}

/** A value as the applicant reads it: the filter's words, not its keys. */
function shown(field: string, value: unknown): string {
	const name = SEARCH_FILTER_NAMES.find((filter) => filterField(filter) === field);
	if (!name) return renderValue(Array.isArray(value) ? value.join('; ') : value);
	const { values } = SEARCH_FILTER_DEFINITIONS[name];
	return renderValue(
		wanted(name, value)
			.map((key) => values[key] ?? key)
			.join(', ')
	);
}

/** `found` is the places by the names they were found under, which is what will be searched. */
function changes(
	fields: Record<string, unknown>,
	previous: Record<string, unknown>
): ProposedChange[] {
	const found = Array.isArray(previous.found) ? previous.found : null;
	return Object.keys(LABELS)
		.filter((field) => field in fields)
		.map((field) => ({
			field,
			label: LABELS[field],
			from: shown(field, previous[field]),
			to:
				field === SITE
					? String(previous.site ?? fields[SITE])
					: shown(field, field === PLACES && found ? found : fields[field])
		}))
		.filter((change) => change.from !== change.to);
}

const taskLabel = (site: string | null | undefined, note: string | null, keywords: string | null) =>
	[site ?? 'Import', note ?? keywords].filter(Boolean).join(': ');

const FILTER_LINES = SEARCH_FILTER_NAMES.map((name) => {
	const keys = Object.keys(SEARCH_FILTER_DEFINITIONS[name].values);
	return `- "${filterField(name)}": ${SINGLE.includes(name) ? 'one' : 'any'} of ${keys.join(', ')}`;
}).join('\n');

const SEARCH_CONTRACT = `- "${KEYWORDS}": what to type in the site's search. A job title or one
  skill finds more than a sentence.
- "${PLACES}": cities, provinces, countries or regions, a city as "City,
  Country". A browser site takes one, a feed several.
- "${REMOTE}": feeds only. True adds remote postings from any country.
${FILTER_LINES}
- "${MAX_JOBS}": the most jobs one run reads, 1 to ${JOBS_MAX}.
- "${NOTE}": a short name for the task, which they see in their list.`;

/* ------------------------------------------------------------------ *
 * add_import_task
 * ------------------------------------------------------------------ */

type OfferedSite = Awaited<ReturnType<typeof sitesOffered>>[number];

const siteSent = (fields: Record<string, unknown>, current: Record<string, unknown>) =>
	((current.sites ?? []) as OfferedSite[]).find((site) => site.id === fields[SITE]) ?? null;

const addImportTask: CapabilityDef = {
	title: 'Set up a job import',
	fields: { [SITE]: 'int', ...SEARCH_FIELDS },
	requiredFields: [SITE],

	resolve: async (entity, actor) =>
		entity
			? null
			: { id: actor.profileId, label: 'their import tasks', path: IMPORT_TASKS_PAGE.path },
	authorize: async (target, actor) => target.id === actor.profileId,
	current: async (_target, actor) => {
		const user = await importTaskUser(actor.profileId);
		return { sites: user ? await sitesOffered(user.id, actor.profileId) : [] };
	},

	contract: `Set up an import task: one search on one job site. It is made paused and
without a schedule, and searches nothing until the applicant starts it on its
page. You cannot start it, so give them the link from the reply.

Call list_job_platforms first for the sites and how well each works, and
list_import_tasks for what they already search, so you make no second one.
Their profile and match settings answer most of what to search for; ask only
what those leave open.

- "${SITE}": the site, by its id from list_job_platforms. A site that is not
  listed is theirs to add, on ${IMPORT_TASKS_PAGE.path}.
${SEARCH_CONTRACT}`,

	validate: (fields, current) => {
		const site = siteSent(fields, current);
		if (!site) {
			return {
				ok: false,
				error: `There is no job site ${fields[SITE] ?? ''} to pick. Call list_job_platforms for the ids.`
			};
		}
		if (site.status === PLATFORM_PAUSED) {
			return {
				ok: false,
				error: `${site.name} is paused: nothing searches it. Pick another site.`
			};
		}
		const problem = searchProblem(fields, site, false);
		return problem ? { ok: false, error: problem } : { ok: true };
	},

	beforeImage: async (_target, current, _actor, fields) => {
		const site = siteSent(fields, current);
		const where = await whereAfter(fields, isFeed(site), NOWHERE);
		return { site: site?.name ?? null, found: whereNames(where, isFeed(site)) };
	},
	guardedKeys: [],
	describeChanges: changes,
	approvalNote: () =>
		'Approving makes the task, paused and without a schedule. It searches nothing until it is ' +
		'started on its page.',

	apply: async (_target, fields, current, actor) => {
		const site = siteSent(fields, current);
		const user = await importTaskUser(actor.profileId);
		if (!site || !user) throw new ApplyRefusal('That job site is no longer available.');
		const feed = isFeed(site);
		const where = await whereAfter(fields, feed, NOWHERE);
		// On the device the task form would put it on: the one connected now. With
		// none, the server's default, and the start says a device is missing.
		const device = feed ? null : await getPreferredDevice(user.id);
		const keywords = text(fields[KEYWORDS]);
		const note = text(fields[NOTE]);

		const outcome = await createImportTask(
			{
				site: {
					platformId: site.id,
					isNew: false,
					url: null,
					name: null,
					loginPageUrl: null
				},
				searchUrl: null,
				searchTerm: keywords,
				searchLocation: where.text,
				searchPlaces: where.places.length > 0 ? where.places : null,
				searchRemoteAnywhere: where.remote,
				searchFilters: filtersAfter({}, fields),
				note,
				isActive: false,
				loginMode: defaultLoginMode(!feed && !!site.login_page_url),
				account: { credentialId: null, newUsername: null },
				browserProvider: device ? 'tunnel' : null,
				deviceId: device?.apiKeyId ?? null,
				maxJobs: Number(fields[MAX_JOBS]) || (config.defaultMaxJobs ?? 25),
				skipFirst: null,
				stopAfterDuplicates: 5,
				skipExisting: true,
				keepMinimized: true,
				scheduleIntervalHours: null
			},
			{ user, profileId: actor.profileId }
		);
		if (!outcome.ok) throw new ApplyRefusal(outcome.error);
		return {
			id: outcome.taskId,
			label: taskLabel(site.name, note, keywords),
			path: importTaskPath(outcome.taskId)
		};
	},

	appliedNote: (target) =>
		`This is import task ${target.id}. It is paused and has no schedule, so it searches ` +
		`nothing yet: the applicant looks it over and starts it at ` +
		`${absoluteUrl(target.path ?? importTaskPath(target.id))}. Until then edit_import_task changes it at ` +
		`once, and they can undo it at /data/ai-changes.`,

	// The logged target is the task, where `authorize` answers for the profile.
	authorizeRevert: async (target, actor) =>
		(await readTaskToEdit(actor.profileId, target.id)) !== null,
	revert: async (target, _previous, actor) => {
		if (!(await deleteDraftTask(actor.profileId, target.id))) {
			throw new Error('That import has been started since. Delete it on its own page.');
		}
	}
};

/* ------------------------------------------------------------------ *
 * edit_import_task
 * ------------------------------------------------------------------ */

const taskOf = (current: Record<string, unknown>) => (current.task ?? null) as TaskToEdit | null;

/** A pause and nothing else: it can only stop work, so it needs nobody's leave. */
const onlyPauses = (fields: Record<string, unknown>) =>
	fields[PAUSED] === true && Object.keys(fields).length === 1;

const waits = (fields: Record<string, unknown>, task: TaskToEdit | null) =>
	!onlyPauses(fields) && !task?.draft;

/** The columns a write of these fields sets, the where already looked up. */
function columnsFor(
	fields: Record<string, unknown>,
	task: TaskToEdit,
	where: TaskWhere | null
): ImportTaskChanges {
	const body: ImportTaskChanges = {};
	if (KEYWORDS in fields) body.search_term = text(fields[KEYWORDS]);
	if (NOTE in fields) body.note = text(fields[NOTE]);
	if (MAX_JOBS in fields) body.max_jobs = Number(fields[MAX_JOBS]) || null;
	if (SEARCH_FILTER_NAMES.some((name) => filterField(name) in fields)) {
		body.search_filters = filtersAfter(task.search_filters, fields);
	}
	if (where) Object.assign(body, where);
	if (fields[PAUSED] === true) body.is_active = false;
	return body;
}

const writesWhere = (fields: Record<string, unknown>) => PLACES in fields || REMOTE in fields;

async function update(actor: CapabilityActor, taskId: number, body: ImportTaskChanges) {
	const user = await importTaskUser(actor.profileId);
	if (!user) throw new ApplyRefusal('That profile is no longer there.');
	const outcome = await updateImportTask(taskId, body, { user, isStaff: false });
	if (!outcome.ok) throw new ApplyRefusal(outcome.error);
}

const editImportTask: CapabilityDef = {
	title: 'Change a job import',
	fields: { ...SEARCH_FIELDS, [PAUSED]: 'boolean' },

	// No page offers this; MCP names the task through `mcp/entities.ts`.
	resolve: async () => null,
	authorize: async (target, actor) => (await readTaskToEdit(actor.profileId, target.id)) !== null,
	current: async (target, actor) => {
		const task = await readTaskToEdit(actor.profileId, target.id);
		if (!task) return {};
		const feed = isFeed(task.job_platform);
		const where = whereOf(task, feed);
		const filters = normalizeFilters(task.search_filters);
		return {
			[KEYWORDS]: task.search_term,
			[PLACES]: whereNames(where, feed),
			[REMOTE]: where.remote,
			...Object.fromEntries(
				SEARCH_FILTER_NAMES.map((name) => {
					const keys = wanted(name, filters[name]);
					return [filterField(name), SINGLE.includes(name) ? (keys[0] ?? null) : keys];
				})
			),
			[MAX_JOBS]: task.max_jobs,
			[NOTE]: task.note,
			[PAUSED]: !task.is_active,
			task
		};
	},

	contract: `Change what an import task searches for, or pause it. Send only what
changes; a list is written whole, and null or an empty list clears a field.

A task that is paused, has no schedule and never ran changes at once. A change
to any other waits for the applicant's approval, because it is a search they
already let run. A call that sends only "${PAUSED}" applies at once.

- "${PAUSED}": true pauses the task until the applicant resumes it. You cannot
  resume, start or schedule one: they do that on its page.
${SEARCH_CONTRACT}

The site of a task, and an address it opens, are changed on its page.`,

	validate: (fields, current) => {
		const task = taskOf(current);
		if (!task) return { ok: false, error: 'That import task is no longer there.' };
		if (PAUSED in fields && fields[PAUSED] !== true) {
			return {
				ok: false,
				error:
					`${PAUSED} can only be true. The applicant starts or resumes a task ` +
					`themselves, at ${absoluteUrl(importTaskPath(task.id))}.`
			};
		}
		if (MAX_JOBS in fields && fields[MAX_JOBS] === null) {
			return { ok: false, error: `${MAX_JOBS} is a number from 1 to ${JOBS_MAX}.` };
		}
		const problem = searchProblem(fields, task.job_platform, !!task.search_url);
		return problem ? { ok: false, error: problem } : { ok: true };
	},

	tierFor: (fields, current) =>
		waits(fields, taskOf(current))
			? { tier: 2, reason: 'This changes a search the applicant has already let run.' }
			: { tier: 1, reason: 'Nothing runs because of it.' },

	beforeImage: async (_target, current, _actor, fields) => {
		const task = taskOf(current);
		const image = Object.fromEntries(
			Object.keys(fields)
				.filter((field) => field in current)
				.map((field) => [field, current[field]])
		);
		if (!task || !writesWhere(fields)) return image;
		const feed = isFeed(task.job_platform);
		const { search_places, search_location, search_remote_anywhere } = task;
		return {
			...image,
			found: whereNames(await whereAfter(fields, feed, whereOf(task, feed)), feed),
			// The places themselves, for the undo: their names could be found as others.
			where: { search_places, search_location, search_remote_anywhere }
		};
	},
	// The image holds each field's old value under its own name, so two waiting
	// requests can be made one, and each value is checked at approval.
	waitingRequests: 'merge',
	guardedKeys: [...Object.keys(SEARCH_FIELDS), PAUSED],
	describeChanges: changes,

	apply: async (target, fields, current, actor, context) => {
		const task = taskOf(current);
		if (!task) throw new ApplyRefusal('That import task is no longer there.');
		// The tier was decided on an earlier read. A task started since is no draft.
		if (!context?.approval && waits(fields, task)) {
			throw new ApplyRefusal(
				'That task was started while you were changing it, so the change needs their ' +
					'approval now. Send it again.'
			);
		}
		const feed = isFeed(task.job_platform);
		const where = writesWhere(fields) ? await whereAfter(fields, feed, whereOf(task, feed)) : null;
		await update(
			actor,
			target.id,
			columnsFor(
				fields,
				task,
				where && {
					search_places: where.places.length > 0 ? where.places : null,
					search_location: where.text,
					search_remote_anywhere: where.remote
				}
			)
		);
	},

	revert: async (target, previous, actor) => {
		const task = await readTaskToEdit(actor.profileId, target.id);
		if (!task) throw new Error('That import task is no longer there.');
		const body = columnsFor(previous, task, (previous.where as TaskWhere | undefined) ?? null);
		if (previous[PAUSED] === false) body.is_active = true;
		if (Object.keys(body).length === 0) {
			throw new Error('edit_import_task recorded nothing this can put back');
		}
		await update(actor, target.id, body);
	}
};

export const IMPORT_TASK_CAPABILITIES: Record<ImportTaskCapability, CapabilityDef> = {
	add_import_task: addImportTask,
	edit_import_task: editImportTask
};

/** The name a result, a request and the history give a task. */
export function importTaskLabel(task: TaskToEdit): string {
	return taskLabel(task.job_platform?.name, task.note, task.search_term);
}
