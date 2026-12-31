import { describe, expect, it } from 'vitest';
import {
	stepsByStatus,
	stepsFor,
	type InterviewRound,
	type StatusFacts
} from './application-status.ts';
import {
	addRound,
	canMarkCurrent,
	goToRound,
	currentStepKey,
	moveToStage,
	removeRound,
	roundOf,
	saveRound,
	stepActions,
	stepPlace,
	type StatusMove
} from './status-steps.ts';

const TODAY = '2026-10-02';
const round = (over: Partial<InterviewRound> = {}): InterviewRound => ({
	kind: null,
	date: null,
	time: null,
	with: null,
	...over
});
const first = round({ kind: 'Intro', date: '2026-09-20' });
const second = round({ kind: 'Technical', date: '2026-10-08' });
const interviewing: StatusFacts = { status: 'interviewing', interview_rounds: [first, second] };
const offered: StatusFacts = {
	status: 'negotiating',
	status_step: 'Counter-offer sent',
	interview_rounds: [first, second]
};

describe('currentStepKey', () => {
	it('is the step the application is at', () => {
		expect(currentStepKey({ status: 'draft' }, TODAY)).toBe('applied');
		expect(currentStepKey({ status: 'sent' }, TODAY)).toBe('applied');
		expect(currentStepKey(interviewing, TODAY)).toBe('round-1');
		expect(currentStepKey(interviewing, '2026-09-19')).toBe('round-0');
		expect(currentStepKey(offered, TODAY)).toBe('offer');
		expect(currentStepKey({ status: 'rejected' }, TODAY)).toBe('result');
	});

	it('is a round to add when interviewing without one', () => {
		expect(currentStepKey({ status: 'interviewing', interview_rounds: [] }, TODAY)).toBe('add');
	});
});

describe('stepPlace', () => {
	it('says whether a step is behind, here or ahead', () => {
		expect(stepPlace(interviewing, 'applied')).toBe('back');
		expect(stepPlace(interviewing, 'round-0')).toBe('here');
		expect(stepPlace(interviewing, 'offer')).toBe('ahead');
		expect(stepPlace({ status: 'draft' }, 'applied')).toBe('here');
		expect(stepPlace({ status: 'withdrawn' }, 'round-0')).toBe('back');
	});
});

describe('what a change writes', () => {
	it('keeps the rounds on the way to an offer and an ending', () => {
		expect(moveToStage(interviewing, 'negotiating', 'Offer received')).toEqual({
			status: 'negotiating',
			step: 'Offer received',
			rounds: [first, second]
		});
		expect(moveToStage(offered, 'rejected', null).rounds).toHaveLength(2);
	});

	it('drops the rounds on the way back to applying', () => {
		expect(moveToStage(interviewing, 'applying', 'Applied').rounds).toEqual([]);
	});

	it('reads a stage left blank as none', () => {
		expect(moveToStage(offered, 'negotiating', '  ').step).toBeNull();
	});

	it('corrects a round without moving the application', () => {
		const fixed = round({ kind: 'Intro', date: '2026-09-21' });
		expect(saveRound(offered, 0, fixed)).toEqual({
			status: 'negotiating',
			step: 'Counter-offer sent',
			rounds: [fixed, second]
		});
	});

	it('goes back to interviewing only when asked, without the stage it leaves', () => {
		expect(saveRound(offered, 1, second, true)).toEqual({
			status: 'interviewing',
			step: null,
			rounds: [first, { ...second, current: true }]
		});
	});

	it('never writes a status that is only read', () => {
		expect(saveRound({ ...offered, status: 'offered' }, 0, first).status).toBe('negotiating');
		expect(saveRound({ ...offered, status: 'withdrawn' }, 0, first).status).toBe('withdrawn');
	});

	it('adds and removes a round', () => {
		expect(addRound({ status: 'applying', status_step: 'Applied' }, first)).toEqual({
			status: 'interviewing',
			step: null,
			rounds: [first]
		});
		expect(removeRound(interviewing, 0).rounds).toEqual([second]);
	});
});

describe('which round they are at', () => {
	const planned = [round({ kind: 'Intro', current: true }), round({ kind: 'Technical' })];

	it('can be said for a round that is planned, and not for the one they are at', () => {
		expect(canMarkCurrent(planned, 1, TODAY)).toBe(true);
		expect(canMarkCurrent(planned, 0, TODAY)).toBe(false);
	});

	it('cannot be a round whose follow-up is booked already', () => {
		expect(canMarkCurrent([first, second], 0, TODAY)).toBe(false);
	});

	it('is a round marked as done again when they go back to it, booked follow-up or not', () => {
		const rounds = [round({ kind: 'Intro', done: true }), { ...second, date: '2090-01-06' }];
		expect(canMarkCurrent(rounds, 0, TODAY)).toBe(true);
		const app = { status: 'negotiating', interview_rounds: rounds };
		const back = goToRound(app, 0, rounds[0]);
		expect(back.status).toBe('interviewing');
		expect(back.rounds[0]).toEqual(round({ kind: 'Intro', current: true }));
		expect(currentStepKey({ status: back.status, interview_rounds: back.rounds }, TODAY)).toBe(
			'round-0'
		);
	});

	it('stays when a round is planned behind it', () => {
		const app = { status: 'interviewing', interview_rounds: [round({ kind: 'Intro' })] };
		expect(addRound(app, round({ kind: 'Team' }), TODAY).rounds.map((r) => !!r.current)).toEqual([
			true,
			false
		]);
	});

	it('is the new round when it brings them back from an ending', () => {
		const app = { status: 'rejected', interview_rounds: [first, second] };
		expect(addRound(app, round(), TODAY).rounds.map((r) => !!r.current)).toEqual([
			false,
			false,
			true
		]);
	});

	it('is open again when a round marked as done gets a new day', () => {
		const held = round({ kind: 'Intro', current: true, done: true });
		const app = { status: 'interviewing', interview_rounds: [held] };
		const moved = saveRound(app, 0, { ...held, date: '2026-10-08' }, false, TODAY);
		expect(moved.rounds).toEqual([round({ kind: 'Intro', date: '2026-10-08', current: true })]);
	});

	it('does not open the round before again when the current one is removed', () => {
		const app = {
			status: 'interviewing',
			interview_rounds: [round({ kind: 'Intro' }), round({ kind: 'Technical', current: true })]
		} as StatusFacts;
		const left = removeRound(app, 1, TODAY).rounds;
		expect(left).toEqual([round({ kind: 'Intro', current: true, done: true })]);
		expect(stepActions({ ...app, interview_rounds: left }, { sent: true, on: TODAY }).next).toEqual(
			expect.arrayContaining([expect.objectContaining({ label: 'Invited to a next round' })])
		);
	});

	it('goes to the one before when the current one is removed', () => {
		const app = { status: 'interviewing', interview_rounds: [first, { ...second, current: true }] };
		expect(removeRound(app as StatusFacts, 1).rounds).toEqual([{ ...first, current: true }]);
	});
});

it('roundOf reads the index out of a round, and only out of a round', () => {
	expect(roundOf('round-3')).toBe(3);
	expect(roundOf('add')).toBe(-1);
});

describe('stepActions', () => {
	const labels = (app: StatusFacts, sent = true) => {
		const { next, previous } = stepActions(app, { sent, on: TODAY });
		return [next.map((a) => a.label), previous?.label ?? null];
	};
	const at = (...interview_rounds: InterviewRound[]): StatusFacts => ({
		status: 'interviewing',
		interview_rounds
	});

	it('goes from sending it to being invited', () => {
		expect(labels({ status: 'applying', status_step: 'Preparing' }, false)).toEqual([
			['Done'],
			null
		]);
		expect(labels({ status: 'applying', status_step: 'Applied' })).toEqual([
			['Invited to an interview'],
			'Not sent yet after all'
		]);
	});

	it('books a round, then says it is done, then where it led', () => {
		const intro = round({ kind: 'Intro' });
		expect(labels(at(intro))).toEqual([['Set a date', "It's done"], 'Back to applied']);
		expect(labels(at({ ...intro, date: '2026-10-08' }))[0]).toEqual(['Done']);
		expect(labels(at({ ...intro, done: true }))).toEqual([
			['Invited to a next round', 'Got an offer'],
			'Not done yet'
		]);
		expect(labels(at({ ...intro, kind: 'Final', done: true }))[0]).toEqual(['Got an offer']);
	});

	it('says which one finishes what is next to do, and none when it is up to them', () => {
		const finishing = (app: StatusFacts) =>
			stepActions(app, { sent: true, on: TODAY })
				.next.filter((a) => a.completes)
				.map((a) => a.label);
		const intro = round({ kind: 'Intro' });
		expect(finishing({ status: 'applying', status_step: 'Preparing' })).toEqual(['Done']);
		expect(finishing({ status: 'applying', status_step: 'Applied' })).toEqual([]);
		expect(finishing(at(intro))).toEqual(['Set a date']);
		expect(finishing(at({ ...intro, date: '2026-10-08' }))).toEqual(['Done']);
		expect(finishing(at({ ...intro, done: true }))).toEqual([]);
	});

	it('goes on to the round planned next, and there', () => {
		const app = at(round({ kind: 'Intro', current: true, done: true }), round({ kind: 'Team' }));
		const [onward] = stepActions(app, { sent: true, on: TODAY }).next;
		expect(onward.label).toBe('On to Team interview');
		const { status, rounds } = (onward as { move: StatusMove }).move;
		expect(currentStepKey({ status, interview_rounds: rounds }, TODAY)).toBe('round-1');
	});

	it('goes back a round only where that would hold', () => {
		expect(labels(at(round({ kind: 'Intro' }), round({ kind: 'Team', current: true })))[1]).toBe(
			'Back to Intro call'
		);
		// Booked for the second, the first would be skipped past again.
		expect(labels(interviewing)[1]).toBeNull();
	});

	it('answers an offer by its stage', () => {
		const offer = (status_step: string) => labels({ ...offered, status_step });
		expect(offer('Offer received')).toEqual([
			['I accepted it', 'I made a counter-offer'],
			'Back to Technical interview'
		]);
		expect(offer('Counter-offer sent')[0]).toEqual(['They revised it', 'I accepted it']);
		expect(offer('In their own words')[0]).toEqual(['I accepted it']);
	});

	it('follows a job they took, and takes back an ending', () => {
		const taken = (status_step: string | null) => labels({ status: 'accepted', status_step });
		expect(taken(null)).toEqual([['I started'], 'Back to the offer']);
		expect(taken('Started')[0]).toEqual(['It ended']);
		expect(taken('Ended')[0]).toEqual(['Started again']);
		expect(labels({ status: 'rejected' })).toEqual([[], 'Back to applied']);
		expect(labels({ status: 'withdrawn' }, false)).toEqual([[], 'Back to applying']);
	});

	it('writes only stages the status has', () => {
		for (const [status, steps] of Object.entries(stepsByStatus)) {
			for (const status_step of [null, ...steps]) {
				const { next, previous } = stepActions({ status, status_step }, { sent: true, on: TODAY });
				for (const action of [...next, previous]) {
					if (!action || !('move' in action) || !action.move.step) continue;
					expect(stepsFor(action.move.status), action.label).toContain(action.move.step);
				}
			}
		}
	});
});
