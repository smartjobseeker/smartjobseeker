/**
 * Editing an application's status from its track: each step opens on what can
 * be said about it, and these work out what a change to that step writes.
 */

import { today } from '#lib/application-records.ts';
import {
	currentRoundIndex,
	getStepperPhase,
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
 * put right long after the offer. With `reopen`, also go back to interviewing.
 */
export function saveRound(
	app: StatusFacts,
	index: number,
	round: InterviewRound,
	reopen = false
): StatusMove {
	return {
		status: reopen ? 'interviewing' : settable(app.status),
		step: reopen ? null : (app.status_step ?? null),
		rounds: (app.interview_rounds ?? []).map((old, i) => (i === index ? round : old))
	};
}

/** A new round, which means being invited to one: interviewing, from wherever it was. */
export function addRound(app: StatusFacts, round: InterviewRound): StatusMove {
	return {
		status: 'interviewing',
		step: null,
		rounds: [...(app.interview_rounds ?? []), round]
	};
}

export function removeRound(app: StatusFacts, index: number): StatusMove {
	return {
		status: settable(app.status),
		step: app.status_step ?? null,
		rounds: (app.interview_rounds ?? []).filter((_, i) => i !== index)
	};
}
