/**
 * Editing an application's status from its track: each step opens on what can
 * be said about it, and these work out what a change to that step writes.
 */

import { today } from '#lib/application-records.ts';
import {
	acceptedStages,
	appendRound,
	changedRound,
	currentRoundIndex,
	defaultStepByStatus,
	FINAL_ROUND_KIND,
	getStepperPhase,
	markCurrentRound,
	MAX_ROUNDS,
	nextStep,
	roundName,
	roundState,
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
	here = false,
	on: string = today()
): StatusMove {
	const rounds = (app.interview_rounds ?? []).map((old, i) =>
		i === index ? changedRound(old, round, on) : old
	);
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

/**
 * Without the round they are at, they are at the one before it, which they had
 * passed: without a date it says so itself from here on.
 */
export function removeRound(app: StatusFacts, index: number, on: string = today()): StatusMove {
	const before = app.interview_rounds ?? [];
	const wasAt = currentRoundIndex(before, on) === index;
	const left = before
		.map((round, i) =>
			wasAt && i === index - 1 && !round.date ? { ...round, done: true as const } : round
		)
		.filter((_, i) => i !== index);
	return {
		status: settable(app.status),
		step: app.status_step ?? null,
		rounds: before[index]?.current ? markCurrentRound(left, Math.max(0, index - 1)) : left
	};
}

/**
 * One thing to do from where the application is. It writes a `move`, opens
 * another step to say more there first, or opens the date of this round.
 */
export type StepAction = {
	label: string;
	/** It finishes what `nextStep` names, so it goes beside that: "Send application", "Done". */
	completes?: true;
} & ({ move: StatusMove } | { open: StepKey } | { edit: 'date' });

export interface StepActions {
	/** What logically comes next, the likeliest first. */
	next: StepAction[];
	/** One step back, for a move made by mistake. */
	previous: StepAction | null;
}

/**
 * What can be done from the step the application is at. Stopping or pausing it is
 * not in here (`endingsFrom`), and anything further away is on the track.
 */
export function stepActions(
	app: StatusFacts,
	{ sent, on = today() }: { sent: boolean; on?: string }
): StepActions {
	const rounds = app.interview_rounds ?? [];
	const at = currentRoundIndex(rounds, on);
	const back = (index: number): StepAction =>
		index === -1
			? { label: sent ? 'Back to applied' : 'Back to applying', open: 'applied' }
			: { label: `Back to ${roundName(rounds, index)}`, open: `round-${index}` };
	const stage = (label: string, status: string, step: string | null): StepAction => ({
		label,
		move: moveToStage(app, status, step)
	});

	switch (phaseOf(app.status)) {
		case 'applying':
			return nextStep(app, on)?.waiting
				? {
						next: [{ label: 'Invited to an interview', open: 'add' }],
						previous: stage('Not sent yet after all', 'applying', 'Preparing')
					}
				: {
						next: [{ ...stage('Done', 'applying', 'Applied'), completes: true }],
						previous: null
					};

		case 'interviewing': {
			// Without a round, the step it is at is the form to add one.
			if (at === -1) return { next: [], previous: null };
			const round = rounds[at];
			const state = roundState(rounds, at, on);
			// Not to a round it would skip past again, the next one being booked.
			const previous = at === 0 || canMarkCurrent(rounds, at - 1, on) ? back(at - 1) : null;
			if (state !== 'done') {
				const move = saveRound(app, at, { ...round, done: true }, true);
				return {
					next:
						state === 'unscheduled'
							? [
									{ label: 'Set a date', edit: 'date', completes: true },
									// Not "Done", which would read as having scheduled it.
									{ label: "It's done", move }
								]
							: [{ label: 'Done', move, completes: true }],
					previous
				};
			}
			const offer = stage('Got an offer', 'negotiating', defaultStepByStatus.negotiating);
			const onward: StepAction[] = rounds[at + 1]
				? [
						{
							label: `On to ${roundName(rounds, at + 1)}`,
							move: goToRound(app, at + 1, rounds[at + 1])
						}
					]
				: round.kind !== FINAL_ROUND_KIND && rounds.length < MAX_ROUNDS
					? [{ label: 'Invited to a next round', open: 'add' }]
					: [];
			return {
				next: [...onward, offer],
				previous: round.done ? { label: 'Not done yet', move: goToRound(app, at, round) } : previous
			};
		}

		case 'negotiating': {
			const accept = stage('I accepted it', 'accepted', null);
			const next: Record<string, StepAction[]> = {
				'Offer received': [
					accept,
					stage('I made a counter-offer', 'negotiating', 'Counter-offer sent')
				],
				'Counter-offer sent': [
					stage('They revised it', 'negotiating', 'Revised offer received'),
					accept
				],
				'Revised offer received': [
					accept,
					stage('I made a counter-offer', 'negotiating', 'Counter-offer sent')
				]
			};
			return { next: next[app.status_step ?? ''] ?? [accept], previous: back(at) };
		}

		default: {
			if (app.status !== 'accepted') return { next: [], previous: back(at) };
			const { started, ended } = acceptedStages;
			return {
				next: [
					app.status_step === started
						? stage('It ended', 'accepted', ended)
						: stage(app.status_step === ended ? 'Started again' : 'I started', 'accepted', started)
				],
				previous: { label: 'Back to the offer', open: 'offer' }
			};
		}
	}
}
