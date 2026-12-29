import { describe, expect, it } from 'vitest';
import type { InterviewRound, StatusFacts } from './application-status.ts';
import {
	addRound,
	canMarkCurrent,
	goToRound,
	currentStepKey,
	moveToStage,
	removeRound,
	roundOf,
	saveRound,
	stepPlace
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

	it('goes to the one before when the current one is removed', () => {
		const app = { status: 'interviewing', interview_rounds: [first, { ...second, current: true }] };
		expect(removeRound(app as StatusFacts, 1).rounds).toEqual([{ ...first, current: true }]);
	});
});

it('roundOf reads the index out of a round, and only out of a round', () => {
	expect(roundOf('round-3')).toBe(3);
	expect(roundOf('add')).toBe(-1);
});
