/**
 * `start_import_tasks`: run import tasks, put them on a schedule, or both, for
 * several tasks with one approval (sjs-ops planning/IMPORT-TASKS-MCP.md).
 *
 * An import uses the applicant's plan and their browser, so this is always a
 * request, whatever the key may do, and `apply` refuses a write nobody approved.
 *
 * What they approve is what the card showed. The before-image holds each task's
 * search as they will read it and a fingerprint of it, and a task that is no
 * longer the same voids the request: an agent could otherwise have a narrow
 * search approved and widen it before the click.
 *
 * At approval every check the Run button makes is made again, per task. A task
 * that cannot start does not stop the others, and the result says which and why.
 */
import { createHash } from 'node:crypto';
import { SCHEDULE_DAYS, scheduleWords } from '#lib/import-tasks/schedule-words.ts';
import { SEARCH_FILTER_NAMES } from '#lib/job-platforms/search-filters.ts';
import type { ChangeFact } from '#lib/utils/change-analysis.ts';
import { getSpendEligibility } from '#lib/server/account/spend-eligibility.ts';
import type { ImportTaskUser } from '#lib/server/import-tasks/outcome.ts';
import {
	type ImportTaskRow,
	importTaskRows,
	withBlockers
} from '#lib/server/import-tasks/read-tasks.ts';
import { type RunsOn, runsOn, runsOnWords } from '#lib/server/import-tasks/runs-on.ts';
import { DEFAULT_SCHEDULE_HOUR } from '#lib/server/import-tasks/schedule.ts';
import { startImportRun } from '#lib/server/import-tasks/start-run.ts';
import type { TaskRow } from '#lib/server/import-tasks/task-lock.ts';
import { importTaskUser } from '#lib/server/import-tasks/task-to-edit.ts';
import { type ImportTaskChanges, updateImportTask } from '#lib/server/import-tasks/update-task.ts';
import { usageEstimate } from '#lib/server/import-tasks/usage-estimate.ts';
import { ApplyRefusal } from './apply-refusal';
import type { CapabilityDef } from './capabilities';
import {
	DEVICE,
	filterField,
	IMPORT_TASKS_PAGE,
	importTaskLabel,
	isFeed,
	JOBS_MAX,
	KEYWORDS,
	LABELS,
	list,
	MAX_JOBS,
	PLACES,
	REMOTE,
	searchFields,
	shown
} from './import-task-fields';

export const START_IMPORT_TASKS = 'start_import_tasks';

const TASKS = 'import.task_ids';
const RUN_NOW = 'import.run_now';
const EVERY_DAYS = 'import.every_days';
const HOUR = 'import.hour';

/** One device does them one after another, minutes apart, so more would take hours. */
const TASKS_MAX = 20;

/** When a task runs by itself. */
interface TaskSchedule {
	is_active: boolean;
	schedule_interval_hours: number | null;
	schedule_preferred_hour: number;
}

/** One task of a request, as it was when the applicant was asked. */
interface AskedTask {
	id: number;
	label: string;
	facts: ChangeFact[];
	/** Of everything that decides what it does. Not the columns: one may hold a private address. */
	fingerprint: string;
	/** The device the card names. Null for a feed, which needs none; absent from an older request. */
	device?: RunsOn | null;
	before: TaskSchedule;
	/** Null when its schedule stays as it is. */
	after: TaskSchedule | null;
}

const rowsOf = (current: Record<string, unknown>) => (current.tasks ?? []) as ImportTaskRow[];
const askedOf = (previous: Record<string, unknown>) => (previous.tasks ?? []) as AskedTask[];
const idsOf = (fields: Record<string, unknown>) => [
	...new Set(Array.isArray(fields[TASKS]) ? (fields[TASKS] as number[]) : [])
];

function chosen(fields: Record<string, unknown>, current: Record<string, unknown>) {
	const rows = new Map(rowsOf(current).map((row) => [row.id, row]));
	return idsOf(fields).flatMap((id) => rows.get(id) ?? []);
}

const scheduleOf = (task: TaskRow): TaskSchedule => ({
	is_active: task.is_active,
	schedule_interval_hours: task.schedule_interval_hours,
	schedule_preferred_hour: task.schedule_preferred_hour ?? DEFAULT_SCHEDULE_HOUR
});

const sameSchedule = (a: TaskSchedule, b: TaskSchedule) =>
	a.is_active === b.is_active &&
	a.schedule_interval_hours === b.schedule_interval_hours &&
	a.schedule_preferred_hour === b.schedule_preferred_hour;

function scheduleAfter(fields: Record<string, unknown>, task: ImportTaskRow): TaskSchedule | null {
	if (!fields[EVERY_DAYS]) return null;
	return {
		is_active: true,
		schedule_interval_hours: Number(fields[EVERY_DAYS]) * 24,
		schedule_preferred_hour:
			typeof fields[HOUR] === 'number' ? fields[HOUR] : scheduleOf(task).schedule_preferred_hour
	};
}

const runsBySchedule = (schedule: TaskSchedule) =>
	schedule.is_active && schedule.schedule_interval_hours !== null;

const inWords = (schedule: TaskSchedule, feed: boolean) =>
	scheduleWords(schedule.schedule_interval_hours ?? 24, schedule.schedule_preferred_hour, feed);

function fingerprint(task: TaskRow): string {
	const decides = [
		task.platform_id,
		task.search_url,
		task.search_term,
		task.search_location,
		task.search_places,
		task.search_remote_anywhere,
		task.search_filters,
		task.max_jobs,
		task.skip_first,
		task.stop_after_duplicates,
		task.skip_existing,
		task.sjsbrowser_api_key,
		scheduleOf(task)
	];
	return createHash('sha256').update(JSON.stringify(decides)).digest('hex');
}

/** What the applicant reads about one task before they say yes. */
function factsOf(
	task: ImportTaskRow,
	runNow: boolean,
	before: TaskSchedule,
	after: TaskSchedule | null,
	device: RunsOn | null
): ChangeFact[] {
	const feed = isFeed(task.job_platform);
	const search = searchFields(task);
	const fact = (field: string): ChangeFact => ({
		label: LABELS[field],
		value: shown(field, search[field])
	});
	const set = (field: string) => list(search[field]).length > 0;

	const was = runsBySchedule(before) ? inWords(before, feed) : null;
	const runs = [
		runNow ? 'once now' : null,
		after
			? inWords(after, feed) + (was && !sameSchedule(before, after) ? ` (it was ${was})` : '')
			: was && `then ${was}, as it does already`
	].filter(Boolean);
	const when = runs.join(after ? ', and ' : ', ');

	return [
		...(task.search_url
			? [{ label: 'Searches', value: 'What is at the address set on its page' }]
			: [
					set(KEYWORDS)
						? fact(KEYWORDS)
						: { label: LABELS[KEYWORDS], value: 'None: it takes any job the site lists' },
					...(set(PLACES) ? [fact(PLACES)] : [])
				]),
		...(search[REMOTE] === true ? [fact(REMOTE)] : []),
		...SEARCH_FILTER_NAMES.map(filterField).filter(set).map(fact),
		{ label: LABELS[MAX_JOBS], value: String(jobsPerRun(task)) },
		...(device ? [{ label: LABELS[DEVICE], value: runsOnWords(device) }] : []),
		{ label: 'Runs', value: `${when[0].toUpperCase()}${when.slice(1)}` }
	];
}

const jobsPerRun = (task: ImportTaskRow) => Math.min(task.max_jobs || JOBS_MAX, JOBS_MAX);

/** The tasks that would not start, with what stops each. Read when the agent asks. */
async function blockedTasks(tasks: ImportTaskRow[], runNow: boolean, userId: string) {
	const checked = await withBlockers(tasks, userId);
	return checked.flatMap((task) => {
		// A schedule may be set while the browser it needs is off.
		const blockers = task.blockers.filter((blocker) => runNow || blocker.key !== 'device');
		return blockers.length > 0
			? [`${importTaskLabel(task)} (task ${task.id}): ${blockers.map((b) => b.detail).join(' ')}`]
			: [];
	});
}

/** What each of these tasks runs on, looked up once per device. Null for a feed. */
async function devicesOf(tasks: ImportTaskRow[], userId: string): Promise<(RunsOn | null)[]> {
	const found = new Map<number | null, Promise<RunsOn>>();
	return Promise.all(
		tasks.map((task) => {
			if (isFeed(task.job_platform)) return null;
			const set = task.sjsbrowser_api_key;
			if (!found.has(set)) found.set(set, runsOn(set, userId));
			return found.get(set)!;
		})
	);
}

const minutesUntil = (at: Date) => Math.max(1, Math.ceil((at.getTime() - Date.now()) / 60_000));

/** Start one task as it was approved. Says what came of it, and whether anything did. */
async function startOne(
	task: ImportTaskRow,
	runNow: boolean,
	after: TaskSchedule | null,
	user: ImportTaskUser
): Promise<{ started: boolean; said: string }> {
	// Until its run is recorded a new task is still a draft, which an agent may
	// change at once, and the ones before it took a while.
	const approved = fingerprint(task);
	const onlyIf = (now: TaskRow) =>
		fingerprint(now) === approved ? null : 'It was changed just now.';

	let said = '';
	if (runNow) {
		const run = await startImportRun(task.id, user, { mayWait: true, onlyIf });
		if (!run.ok) return { started: false, said: `not started. ${run.error}` };
		said =
			run.status !== 'queued'
				? 'it was running already'
				: run.startAt
					? `starts in about ${minutesUntil(run.startAt)} minutes, after the ones before it`
					: 'started';
	}
	if (after) {
		const set = await updateImportTask(task.id, after satisfies ImportTaskChanges, {
			user,
			isStaff: false,
			onlyIf
		});
		if (!set.ok) {
			return {
				started: runNow,
				said: [said, `no schedule set. ${set.error}`].filter(Boolean).join(', ')
			};
		}
		const words = inWords(after, isFeed(task.job_platform));
		said = said ? `${said}, and runs ${words}` : `runs ${words}`;
	}
	return { started: true, said };
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

const changesSchedule = (previous: Record<string, unknown>) =>
	askedOf(previous).some((task) => task.after && !sameSchedule(task.before, task.after));

export const startImportTasks: CapabilityDef = {
	title: 'Start job imports',
	fields: { [TASKS]: 'intArray', [RUN_NOW]: 'boolean', [EVERY_DAYS]: 'int', [HOUR]: 'int' },
	requiredFields: [TASKS, RUN_NOW],
	singleton: true,
	// The new set is the whole of what they are asked.
	waitingRequests: 'replace',

	resolve: async (entity, actor) =>
		entity
			? null
			: { id: actor.profileId, label: IMPORT_TASKS_PAGE.name, path: IMPORT_TASKS_PAGE.path },
	authorize: async (target, actor) => target.id === actor.profileId,
	current: async (_target, actor) => ({ tasks: await importTaskRows(actor.profileId) }),

	contract: `Ask the applicant to run import tasks, to put them on a schedule, or both. They
approve the whole set at once, on a card that shows what each task searches for
and about how much of their plan it takes. Nothing runs before that.

Send every task they want in one call: a new call replaces one still waiting. A
task that is changed after you ask voids the request, so settle the searches
first.

Run a new task once, without a schedule. When it has run, call list_import_tasks
with its task_id and compare the titles it found with what was searched for: a
site can ignore the keywords. Only then ask for a schedule.

- "${TASKS}": the tasks, by their ids from list_import_tasks. At most ${TASKS_MAX}.
- "${RUN_NOW}": true runs each once as soon as they approve. On one device they
  run one after another, a few minutes apart.
- "${EVERY_DAYS}": also run each by itself every so many days:
  ${SCHEDULE_DAYS.join(', ')}. Leave out for no schedule, or to keep the one it has.
- "${HOUR}": the hour a schedule runs at, 0 to 23, in their own time zone.`,

	validate: (fields, current) => {
		const no = (error: string) => ({ ok: false as const, error });
		const ids = idsOf(fields);
		if (ids.length === 0) return no(`${TASKS} needs the id of at least one import task.`);
		if (ids.length > TASKS_MAX) return no(`${TASKS} takes at most ${TASKS_MAX} tasks.`);
		const known = new Set(rowsOf(current).map((row) => row.id));
		const missing = ids.filter((id) => !known.has(id));
		if (missing.length > 0) {
			return no(`There is no import task ${missing.join(' or ')} on this profile.`);
		}
		if (typeof fields[RUN_NOW] !== 'boolean') return no(`${RUN_NOW} is true or false.`);
		const days = fields[EVERY_DAYS] ?? null;
		if (days !== null && !SCHEDULE_DAYS.includes(Number(days))) {
			return no(`${EVERY_DAYS} is one of ${SCHEDULE_DAYS.join(', ')}.`);
		}
		if (days === null && !fields[RUN_NOW]) {
			return no(`This starts nothing. Send ${RUN_NOW} as true, or ${EVERY_DAYS}, or both.`);
		}
		const hour = fields[HOUR] ?? null;
		if (hour !== null && days === null) return no(`${HOUR} goes with ${EVERY_DAYS}.`);
		if (hour !== null && !(Number(hour) >= 0 && Number(hour) <= 23)) {
			return no(`${HOUR} is an hour from 0 to 23.`);
		}
		return { ok: true };
	},

	tierFor: () => ({
		tier: 2,
		reason:
			'An import uses their plan and their browser, so starting one is always theirs to approve.'
	}),

	beforeImage: async (_target, current, actor, fields, context) => {
		const runNow = fields[RUN_NOW] === true;
		const tasks = chosen(fields, current);
		const user = await importTaskUser(actor.profileId);
		if (!user) throw new ApplyRefusal('That profile is no longer there.');
		const devices = await devicesOf(tasks, user.id);
		const asked = tasks.map((task, i): AskedTask => {
			const before = scheduleOf(task);
			const after = scheduleAfter(fields, task);
			const device = devices[i];
			return {
				id: task.id,
				label: importTaskLabel(task),
				facts: factsOf(task, runNow, before, after, device),
				fingerprint: fingerprint(task),
				device,
				before,
				after
			};
		});

		// Held against what they were shown. Here and not by `guardedKeys`, whose
		// refusal could not say which of the tasks it is.
		const stored = context?.approval?.stored;
		if (stored) {
			if (askedOf(stored).some((task) => task.device === undefined)) {
				throw new ApplyRefusal(
					'This was asked before a request said which device an import runs on. Have the app ' +
						'ask again, and the new request says so.'
				);
			}
			const now = new Map(asked.map((task) => [task.id, task.fingerprint]));
			const moved = askedOf(stored).filter((task) => now.get(task.id) !== task.fingerprint);
			if (moved.length > 0) {
				throw new ApplyRefusal(
					`${moved.map((task) => `"${task.label}"`).join(' and ')} changed after this was ` +
						`asked, so what would run is not what this card shows.`
				);
			}
			// A task that is set to no device takes the one that is connected, which can
			// have become somebody else's since.
			const shownDevice = new Map(
				askedOf(stored).map((task) => [task.id, task.device?.device?.id])
			);
			const elsewhere = asked.find(
				({ id, device }) =>
					device?.pinned === false &&
					device.device?.sharedBy &&
					device.device.id !== shownDevice.get(id)
			);
			if (elsewhere) {
				const { name, sharedBy } = elsewhere.device!.device!;
				throw new ApplyRefusal(
					`"${elsewhere.label}" would now run on ${name}, shared by ${sharedBy}, which this ` +
						`card does not show. Connect your own device, or have the app ask again.`
				);
			}
			return { tasks: asked, usage: stored.usage ?? null };
		}

		const blocked = await blockedTasks(tasks, runNow, user.id);
		if (blocked.length > 0) {
			throw new ApplyRefusal(
				`Nothing was asked, because this would not start:\n${blocked.map((b) => `- ${b}`).join('\n')}\n` +
					`Have that put right first, or leave it out and ask for the others.`
			);
		}
		const usage = await usageEstimate(
			user.id,
			tasks.map((task, i) => ({
				jobs: jobsPerRun(task),
				isFeed: isFeed(task.job_platform),
				runNow,
				intervalHours: asked[i].after?.schedule_interval_hours ?? null
			}))
		);
		return { tasks: asked, usage };
	},

	describeChanges: (_fields, previous) =>
		askedOf(previous).map((task) => ({
			field: `task.${task.id}`,
			label: task.label,
			from: '—',
			to: task.facts.map((fact) => `${fact.label}: ${fact.value}`).join('; '),
			facts: task.facts
		})),

	approvalNote: (previous) =>
		[
			previous.usage,
			changesSchedule(previous)
				? 'Undoing this later puts the schedules back as they were, but an import that has started stays.'
				: 'An import that has started cannot be undone.'
		]
			.filter(Boolean)
			.join(' '),

	apply: async (target, fields, current, actor, context) => {
		// The tier says so already. Said again where it would cost something.
		if (!context?.approval?.stored) {
			throw new ApplyRefusal('Only the applicant can start an import, by approving it.');
		}
		const account = await importTaskUser(actor.profileId);
		if (!account || !(await getSpendEligibility(account.id)).allowed) {
			throw new ApplyRefusal('This account cannot run imports right now.');
		}
		// The person approving, with the rights of the session they do it in.
		const user = { ...account, is_staff: actor.isStaff };
		const runNow = fields[RUN_NOW] === true;

		const results: { started: boolean; line: string }[] = [];
		// One after another: each start on a device is spaced from the one before it.
		for (const task of chosen(fields, current)) {
			let outcome: { started: boolean; said: string };
			try {
				outcome = await startOne(task, runNow, scheduleAfter(fields, task), user);
			} catch (e) {
				// The ones before it have started, so this cannot fail them all.
				console.error(`[imports] could not start task ${task.id} from a request`, e);
				outcome = { started: false, said: 'not started. Something went wrong on our side.' };
			}
			results.push({
				started: outcome.started,
				line: sentence(`${importTaskLabel(task)}: ${outcome.said}`)
			});
		}
		const report = results.map((result) => result.line).join('\n');
		if (!results.some((result) => result.started)) throw new ApplyRefusal(report);
		return { ...target, report };
	},

	canRevert: changesSchedule,
	revert: async (_target, previous, actor) => {
		const user = await importTaskUser(actor.profileId);
		const rows = new Map((await importTaskRows(actor.profileId)).map((row) => [row.id, row]));
		// Only where the schedule is still the one this set: a task that did not
		// start never got it, and one changed since is theirs as it is now.
		const ours = askedOf(previous).filter((task) => {
			const row = rows.get(task.id);
			return row && task.after && sameSchedule(scheduleOf(row), task.after);
		});
		if (!user || ours.length === 0) {
			throw new Error('These schedules were changed since, so there is nothing to put back.');
		}
		for (const { id, before } of ours) {
			const outcome = await updateImportTask(id, before satisfies ImportTaskChanges, {
				user,
				isStaff: false
			});
			if (!outcome.ok) throw new Error(outcome.error);
		}
	}
};
