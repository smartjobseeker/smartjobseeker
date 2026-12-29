/**
 * Editing an application's status from its track: each step opens on what can
 * be said about it, and these work out what a change to that step writes.
 */

import { today } from '#lib/application-records.ts';
import {
	appendRound,
	currentRoundIndex,
	getStepperPhase,
	markCurrentRound,
	type InterviewRound,
	type StatusFacts
} from '#lib/application-status.ts';

/** A step of the track. `add` is a round that is not there yet. */
export type StepKey = 'applied' | 'add' | 'offer' | 'result' | `round-${number}`;

/** What a change posts: the whole new state, as the status writer takes it. */
export interface StatusMove {
	status: string;
	step: string | null;
	rounds: InterviewRound[];
}

/**
 * Where a step lies from where the application is: `here` is edited in place,
 * `ahead` moves it on, `back` takes back a move made by mistake.
 */
export type StepPlace = 'here' | 'ahead' | 'back';

const PHASES = ['applying', 'interviewing', 'negotiating', 'result'];

/** The phase, reading a `draft` (the old column default) as applying. */
function phaseOf(status: string): string {
	return status === 'draft' ? 'applying' : getStepperPhase(status);
}

/** The status as one that may be written: older rows hold names nothing sets any more. */
function settable(status: string): string {
	const phase = phaseOf(status);
	return phase === 'result' ? status : phase;
}

function phaseOfStep(key: StepKey): string {
	if (key === 'applied') return 'applying';
	if (key === 'offer') return 'negotiating';
	return key === 'result' ? 'result' : 'interviewing';
}

/** The index of a round's step, or -1 for a step that is not a round. */
export function roundOf(key: StepKey): number {
	return key.startsWith('round-') ? Number(key.slice('round-'.length)) : -1;
}

/** The step the application is at, which is the one its status opens. */
export function currentStepKey(app: StatusFacts, on: string = today()): StepKey {
	switch (phaseOf(app.status)) {
		case 'applying':
			return 'applied';
		case 'interviewing': {
			const index = currentRoundIndex(app.interview_rounds ?? [], on);
			return index === -1 ? 'add' : `round-${index}`;
		}
		case 'negotiating':
			return 'offer';
		default:
			return 'result';
	}
}

export function stepPlace(app: StatusFacts, key: StepKey): StepPlace {
	const from = PHASES.indexOf(phaseOf(app.status));
	const to = PHASES.indexOf(phaseOfStep(key));
	return to === from ? 'here' : to > from ? 'ahead' : 'back';
}

/**
 * Put the application at a stage of applying, negotiating or an ending, whether
 * it is there already or not. Back to applying drops the rounds: an application
 * that has not been interviewed has none (`settleStatusChange`).
 */
export function moveToStage(app: StatusFacts, status: string, step: string | null): StatusMove {
	const rounds = phaseOf(status) === 'applying' ? [] : [...(app.interview_rounds ?? [])];
	return { status, step: step?.trim() || null, rounds };
}

/**
 * Write one round, which leaves the status alone: the date of a round can be
 * put right long after the offer. With `here`, this is the round they are at,
 * which from past the interviews also goes back to them.
 */
export function saveRound(
	app: StatusFacts,
	index: number,
	round: InterviewRound,
	here = false
): StatusMove {
	const rounds = (app.interview_rounds ?? []).map((old, i) => (i === index ? round : old));
	return {
		status: here ? 'interviewing' : settable(app.status),
		step: here ? null : (app.status_step ?? null),
		rounds: here ? markCurrentRound(rounds, index) : rounds
	};
}

/**
 * A new round, which means interviewing, from wherever it was. Added while
 * another is still to come, it is planned after that one (`appendRound`); added
 * from past the interviews, it is the reason to be back in them.
 */
export function addRound(
	app: StatusFacts,
	round: InterviewRound,
	on: string = today()
): StatusMove {
	const before = app.interview_rounds ?? [];
	const back = before.length > 0 && phaseOf(app.status) !== 'interviewing';
	return {
		status: 'interviewing',
		step: null,
		rounds: back
			? markCurrentRound([...before, round], before.length)
			: appendRound(before, round, { on })
	};
}

/** A round they say they are at now, so one marked as done is not done after all. */
export function goToRound(app: StatusFacts, index: number, round: InterviewRound): StatusMove {
	const { done: _, ...open } = round;
	return saveRound(app, index, open, true);
}

/** Whether saying "I'm at this round" would change anything, and would hold. */
export function canMarkCurrent(
	rounds: readonly InterviewRound[],
	index: number,
	on: string = today()
): boolean {
	if (currentRoundIndex(rounds, on) === index) return false;
	const { rounds: after } = goToRound(
		{ status: 'interviewing', interview_rounds: [...rounds] },
		index,
		rounds[index]
	);
	return currentRoundIndex(after, on) === index;
}

/** Without the round they are at, they are at the one before it. */
export function removeRound(app: StatusFacts, index: number): StatusMove {
	const before = app.interview_rounds ?? [];
	const left = before.filter((_, i) => i !== index);
	return {
		status: settable(app.status),
		step: app.status_step ?? null,
		rounds: before[index]?.current ? markCurrentRound(left, Math.max(0, index - 1)) : left
	};
}
