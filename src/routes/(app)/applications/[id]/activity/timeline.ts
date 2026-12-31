/**
 * An application's activity as a timeline: its entries by day, under the phase
 * the application was in (Applying, Interviewing, how it ended).
 */
import { finishedStatuses, getStatusLabel } from '#lib/application-status.ts';
import type { Entry, RecordEntry, StatusEntry } from './activity-stream';

export type TimelineDay = {
	/** The day as YYYY-MM-DD, empty for an entry nothing is known about. */
	key: string;
	items: Entry[];
};

export type TimelinePhase = {
	id: string;
	/** Null when no status was ever logged: a timeline without headings. */
	label: string | null;
	status: string | null;
	/** The change that began it. None for an Applying nobody logged. */
	change: StatusEntry | null;
	days: TimelineDay[];
};

/** The UTC day, which is what `event_date` is written as (`today()`). */
const dayOf = (d: Date | null) => d?.toISOString().slice(0, 10) ?? '';

/**
 * Where an entry goes among the others.
 *
 * An entry says which day it happened, a status change the minute it was
 * logged. For an entry written down the same day, the moment it was written
 * places it among that day's changes. For one written down later only the day
 * is known, and it goes before them: what happened on a day is more often why
 * the status changed than the result of it.
 */
function position(e: Entry): number {
	if (!e.at) return -Infinity;
	if (e.kind === 'status') return e.at.getTime();
	return e.loggedAt && dayOf(e.loggedAt) === dayOf(e.at) ? e.loggedAt.getTime() : e.at.getTime();
}

const byPosition = (a: Entry, b: Entry) =>
	position(a) - position(b) || Number(a.id.slice(1)) - Number(b.id.slice(1));

type Start = { change: StatusEntry | null; label: string; status: string; from: number };

/** The changes that began a phase, oldest first; every other one is a step within it. */
function phaseStarts(records: RecordEntry[], statuses: StatusEntry[]): Start[] {
	const starts: Start[] = [];
	for (const change of statuses.filter((s) => s.at).sort(byPosition)) {
		const label = getStatusLabel(change.to_status);
		const last = starts.at(-1);
		if (last?.label === label) continue;

		const start = { change, label, status: change.to_status, from: position(change) };
		// An ending filed as another ending, with nothing in between, was
		// corrected: it ended once, the way it says now.
		const corrects =
			last &&
			finishedStatuses.includes(last.status) &&
			finishedStatuses.includes(change.to_status) &&
			!records.some((r) => position(r) >= last.from && position(r) < start.from);
		if (corrects) starts.pop();
		starts.push(start);
	}

	// Every application starts with applying, logged or not.
	const first = starts[0];
	const applying = getStatusLabel('applying');
	if (first && first.label !== applying && records.some((r) => position(r) < first.from)) {
		starts.unshift({ change: null, label: applying, status: 'applying', from: -Infinity });
	}
	return starts;
}

/** How many status changes the headings leave out. */
export function hiddenStepCount(records: RecordEntry[], statuses: StatusEntry[]): number {
	return statuses.length - phaseStarts(records, statuses).filter((s) => s.change).length;
}

/** Newest first throughout: phases, the days in them, and what is on a day. */
export function buildTimeline(
	records: RecordEntry[],
	statuses: StatusEntry[],
	{ showSteps = false, type = null }: { showSteps?: boolean; type?: string | null } = {}
): TimelinePhase[] {
	const starts = phaseStarts(records, statuses);
	const heading = new Set(starts.map((s) => s.change?.id));
	const items: Entry[] = [
		...records.filter((r) => !type || r.record_type === type),
		...(showSteps && !type ? statuses.filter((s) => !heading.has(s.id)) : [])
	].sort((a, b) => byPosition(b, a));

	const phases: TimelinePhase[] = starts.length
		? starts.map((s, i) => ({
				id: s.change?.id ?? `phase-${i}`,
				label: s.label,
				status: s.status,
				change: s.change,
				days: []
			}))
		: [{ id: 'all', label: null, status: null, change: null, days: [] }];

	for (const item of items) {
		const at = position(item);
		// What came before the first change belongs to the first phase.
		const index = Math.max(
			0,
			starts.findLastIndex((s) => s.from <= at)
		);
		const { days } = phases[index];
		const key = dayOf(item.at);
		const day = days.at(-1);
		if (day?.key === key) day.items.push(item);
		else days.push({ key, items: [item] });
	}

	return phases.filter((p) => p.days.length > 0 || (p.change && !type)).reverse();
}
