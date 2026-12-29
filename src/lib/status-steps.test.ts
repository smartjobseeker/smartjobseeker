import { describe, expect, it } from 'vitest';
import type { InterviewRound, StatusFacts } from './application-status.ts';
import {
	addRound,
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
			rounds: [first, second]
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

it('roundOf reads the index out of a round, and only out of a round', () => {
	expect(roundOf('round-3')).toBe(3);
	expect(roundOf('add')).toBe(-1);
});
