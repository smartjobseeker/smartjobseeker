import { describe, expect, it } from 'vitest';
import {
	acceptedStages,
	appendRound,
	canEndUnsent,
	changedRound,
	currentRoundIndex,
	describeNextStep,
	endingsFrom,
	finishedStatuses,
	formatRoundWhen,
	inviteToRound,
	isComparedStatus,
	isFinishedStatus,
	markCurrentRound,
	nextStep,
	parseRounds,
	roundKindValues,
	roundName,
	roundState,
	sameRounds,
	stageLabel,
	stageRanks,
	statusOptions,
	stepsByStatus,
	stepsFor,
	type InterviewRound
} from '../application-status';

const TODAY = '2026-10-02';

function round(over: Partial<InterviewRound> = {}): InterviewRound {
	return { kind: null, date: null, time: null, with: null, ...over };
}

describe('endingsFrom', () => {
	it('lets the applicant stop it, and the employer say no, at every point before it ends', () => {
		// Discontinued is how one is set aside: there is no separate archive.
		for (const [status, step] of [
			['draft', null],
			['applying', 'Applied'],
			['interviewing', null],
			['negotiating', 'Offer received']
		] as const) {
			expect(endingsFrom(status, step), status).toEqual(
				expect.arrayContaining(['withdrawn', 'rejected'])
			);
		}
	});

	it('offers a closed position only before the application went out', () => {
		// A posting gone before they applied is how this usually ends. One taken
		// down after ends nothing: employers keep going through what they have.
		const closes = (status: string, step: string | null) =>
			endingsFrom(status, step).includes('position_closed');
		expect(closes('applying', null)).toBe(true);
		expect(closes('applying', 'Preparing')).toBe(true);
		expect(closes('applying', 'Applied')).toBe(false);
		expect(closes('interviewing', null)).toBe(false);
	});

	it('has none for one that is over', () => {
		for (const status of finishedStatuses) expect(endingsFrom(status, null), status).toEqual([]);
	});
});

// A stage list keyed by label alone would let one label in two phases share a
// rank, which `stageRanks` being nested by status is there to prevent.
describe('the stage labels', () => {
	it('name one position each, across every status', () => {
		const seen = new Map<string, string>();
		for (const [phase, steps] of Object.entries(stepsByStatus)) {
			for (const step of steps) {
				expect(seen.get(step) ?? phase, `"${step}" is also a stage of`).toBe(phase);
				seen.set(step, phase);
			}
		}
	});

	it('are not offered for interviewing, which counts rounds instead', () => {
		expect(stepsByStatus.interviewing).toBeUndefined();
		expect(stepsFor('interviewing')).toEqual([]);
	});

	it('are the job’s own under accepted, and absent from the other endings', () => {
		expect(stepsFor('accepted')).toEqual(['Contract signed', 'Started', 'Ended']);
		for (const status of ['rejected', 'withdrawn', 'position_closed']) {
			expect(stepsFor(status), status).toEqual([]);
		}
		// A legacy status reads as its phase, so old rows keep their stage list.
		expect(stepsFor('offered')).toEqual(stepsFor('negotiating'));
		expect(stepsFor('preparing')).toEqual(stepsFor('applying'));
	});
});

// A stage with no rank scores 0, which is correct for a label someone typed and
// wrong for one in the list: a new stage added to the end of a phase would sort
// level with its earliest stage instead of after it.
describe('the stage ranks', () => {
	it('cover every offered stage, and nothing else', () => {
		for (const [phase, steps] of Object.entries(stepsByStatus)) {
			for (const step of steps) {
				expect(stageRanks[phase]?.[step], `${phase}/${step}`).toBeTypeOf('number');
			}
			expect(Object.keys(stageRanks[phase] ?? {}).sort()).toEqual([...steps].sort());
		}
	});

	it('rank nothing above the phases, which are 100 apart in stageRank', () => {
		for (const ranks of Object.values(stageRanks)) {
			for (const [step, rank] of Object.entries(ranks)) {
				expect(rank, step).toBeGreaterThanOrEqual(0);
				expect(rank, step).toBeLessThan(100);
			}
		}
	});
});

describe('roundState', () => {
	it('reads a round dated before today as done, and today or later as upcoming', () => {
		const rounds = [
			round({ date: '2026-10-01' }),
			round({ date: TODAY }),
			round({ date: '2026-10-08' })
		];
		expect(rounds.map((_, i) => roundState(rounds, i, TODAY))).toEqual([
			'done',
			'upcoming',
			'upcoming'
		]);
	});

	it('reads an undated last round as still to book, and an undated earlier one as done', () => {
		// Nobody writes the date of a round they have moved past, and there are no
		// planned rounds: an undated last round is an invitation not yet booked.
		const rounds = [round(), round()];
		expect(roundState(rounds, 0, TODAY)).toBe('done');
		expect(roundState(rounds, 1, TODAY)).toBe('unscheduled');
	});
});

describe('currentRoundIndex', () => {
	it('is the first round not yet done, so two rounds booked at once name the nearer', () => {
		const rounds = [
			round({ kind: 'Intro', date: '2026-09-20' }),
			round({ kind: 'Technical', date: '2026-10-06' }),
			round({ kind: 'Team', date: '2026-10-08' })
		];
		expect(currentRoundIndex(rounds, TODAY)).toBe(1);
	});

	it('is the last round once they are all behind you', () => {
		const rounds = [round({ date: '2026-09-20' }), round({ date: '2026-09-28' })];
		expect(currentRoundIndex(rounds, TODAY)).toBe(1);
	});

	it('is -1 without rounds', () => {
		expect(currentRoundIndex([], TODAY)).toBe(-1);
	});
});

describe('stageLabel', () => {
	it('names the current round in interviewing, with its kind when it has one', () => {
		const rounds = [round({ kind: 'Intro', date: '2026-09-20' }), round({ date: '2026-10-06' })];
		expect(stageLabel({ status: 'interviewing', interview_rounds: rounds }, TODAY)).toBe('Round 2');
		expect(stageLabel({ status: 'interviewing', interview_rounds: rounds }, '2026-09-19')).toBe(
			'Round 1 · Intro'
		);
	});

	it('is the stage itself elsewhere, the job’s under accepted, and nothing after the other endings', () => {
		expect(stageLabel({ status: 'applying', status_step: 'Applied' }, TODAY)).toBe('Applied');
		expect(stageLabel({ status: 'negotiating', status_step: 'Contract review' }, TODAY)).toBe(
			'Contract review'
		);
		expect(stageLabel({ status: 'accepted', status_step: 'Ended' }, TODAY)).toBe('Ended');
		expect(stageLabel({ status: 'accepted', status_step: null }, TODAY)).toBeNull();
		expect(
			stageLabel(
				{ status: 'rejected', status_step: 'Offer received', interview_rounds: [round()] },
				TODAY
			)
		).toBeNull();
	});
});

describe('nextStep', () => {
	it('asks you to send an application still in Preparing, whatever an old applied date says', () => {
		const draft = {
			status: 'applying',
			status_step: 'Preparing',
			application_sent_date: '2026-08-04'
		};
		expect(nextStep(draft, TODAY)).toMatchObject({ label: 'Send application', waiting: false });
	});

	it('waits on the employer once the application is out, including under the old channel stages', () => {
		for (const status_step of ['Applied', 'Applied through job platform', 'E-mail sent']) {
			expect(nextStep({ status: 'applying', status_step }, TODAY), status_step).toMatchObject({
				label: 'Awaiting response',
				waiting: true
			});
		}
	});

	it('goes by the applied date when no stage was set', () => {
		expect(
			nextStep({ status: 'applying', application_sent_date: '2026-09-01' }, TODAY)?.waiting
		).toBe(true);
		expect(nextStep({ status: 'applying' }, TODAY)?.waiting).toBe(false);
	});

	it('asks you to book a round you were invited to', () => {
		const rounds = [round({ kind: 'Intro', date: '2026-09-20' }), round({ kind: 'Technical' })];
		expect(nextStep({ status: 'interviewing', interview_rounds: rounds }, TODAY)).toMatchObject({
			label: 'Schedule technical interview',
			waiting: false
		});
		expect(nextStep({ status: 'interviewing', interview_rounds: [] }, TODAY)?.label).toBe(
			'Schedule round 1'
		);
	});

	it('names a booked round with its date and time, as your next thing', () => {
		const rounds = [round({ kind: 'Intro', date: '2026-10-08', time: '15:30' })];
		expect(nextStep({ status: 'interviewing', interview_rounds: rounds }, TODAY)).toEqual({
			label: 'Scheduled',
			waiting: false,
			date: '2026-10-08',
			time: '15:30'
		});
	});

	it('waits for the result the day after the interview, without anyone moving it', () => {
		// The edit people skipped: Scheduled to Awaiting result, by hand, after
		// every interview. The same stored round reads both ways depending on the day.
		const app = { status: 'interviewing', interview_rounds: [round({ date: '2026-10-08' })] };
		expect(nextStep(app, '2026-10-08')?.waiting).toBe(false);
		expect(nextStep(app, '2026-10-09')).toMatchObject({ label: 'Awaiting result', waiting: true });
	});

	it('says whose move it is at each negotiating stage', () => {
		const at = (status_step: string) => nextStep({ status: 'negotiating', status_step }, TODAY);
		expect(at('Offer received')).toMatchObject({ label: 'Reply to offer', waiting: false });
		expect(at('Counter-offer sent')).toMatchObject({ waiting: true });
		expect(at('Revised offer received')).toMatchObject({ waiting: false });
		expect(at('Background check')).toMatchObject({ waiting: true });
		expect(at('Contract review')).toMatchObject({ label: 'Review the contract', waiting: false });
	});

	it('has no next step for a stage it does not know, or once the application is finished', () => {
		expect(
			nextStep({ status: 'negotiating', status_step: 'Coffee with the CEO' }, TODAY)
		).toBeNull();
		for (const status of finishedStatuses) {
			expect(nextStep({ status }, TODAY), status).toBeNull();
		}
	});

	it('covers every negotiating stage the editor offers', () => {
		for (const status_step of stepsByStatus.negotiating) {
			expect(nextStep({ status: 'negotiating', status_step }, TODAY), status_step).not.toBeNull();
		}
	});
});

describe('parseRounds', () => {
	it('keeps the four fields, turns blanks into null and pads a short time', () => {
		const parsed = parseRounds([
			{ kind: ' Intro ', date: '2026-10-08', time: '9:30', with: 'Anna (CTO)' },
			{ kind: '', date: '', time: null }
		]);
		expect(parsed).toEqual({
			ok: true,
			rounds: [
				{ kind: 'Intro', date: '2026-10-08', time: '09:30', with: 'Anna (CTO)' },
				{ kind: null, date: null, time: null, with: null }
			]
		});
	});

	it('refuses what is not a list of rounds, or a date or time it cannot read', () => {
		expect(parseRounds('Intro').ok).toBe(false);
		expect(parseRounds([null]).ok).toBe(false);
		expect(parseRounds([{ date: '8 October' }]).ok).toBe(false);
		expect(parseRounds([{ time: '25:00' }]).ok).toBe(false);
		expect(parseRounds(Array.from({ length: 21 }, () => ({}))).ok).toBe(false);
	});

	it('accepts a kind of their own, since only the assistant is held to the list', () => {
		expect(roundKindValues).not.toContain('Coffee with the CTO');
		expect(parseRounds([{ kind: 'Coffee with the CTO' }])).toMatchObject({ ok: true });
	});
});

describe('rounds planned ahead', () => {
	const intro = round({ kind: 'Intro' });
	const technical = round({ kind: 'Technical' });
	const team = round({ kind: 'Team' });
	const planned = [{ ...intro, current: true as const }, technical, team];

	it('stay ahead of the round marked as the current one', () => {
		expect(currentRoundIndex(planned, TODAY)).toBe(0);
		expect(planned.map((_, i) => roundState(planned, i, TODAY))).toEqual([
			'unscheduled',
			'unscheduled',
			'unscheduled'
		]);
		const later = markCurrentRound(planned, 1);
		expect(currentRoundIndex(later, TODAY)).toBe(1);
		expect(roundState(later, 0, TODAY)).toBe('done');
		expect(later.filter((r) => r.current)).toHaveLength(1);
	});

	it('wait for a result once the current one is done, until the next is booked', () => {
		const done = [{ ...planned[0], done: true as const }, technical, team];
		const app = (interview_rounds: InterviewRound[]) => ({
			status: 'interviewing',
			interview_rounds
		});
		expect(nextStep(app(done), TODAY)).toMatchObject({ label: 'Awaiting result', waiting: true });
		const booked = [done[0], { ...technical, date: '2026-10-08' }, team];
		expect(currentRoundIndex(booked, TODAY)).toBe(1);
		// The day after, it waits for that one, not for the team round nobody booked.
		expect(currentRoundIndex(booked, '2026-10-09')).toBe(1);
		expect(nextStep(app(booked), '2026-10-09')?.label).toBe('Awaiting result');
	});

	it('are added behind a round still to come, and are the next thing behind one that is done', () => {
		expect(currentRoundIndex(appendRound([intro], technical, { on: TODAY }), TODAY)).toBe(0);
		const past = { ...intro, date: '2026-09-20' };
		expect(appendRound([past], technical, { on: TODAY })).toEqual([past, technical]);
		expect(currentRoundIndex([past, technical], TODAY)).toBe(1);
		expect(appendRound([intro], technical, { movesOn: true, on: TODAY })).toEqual([
			intro,
			technical
		]);
	});

	it('do not become the current round when its day has passed', () => {
		const booked = { ...intro, date: '2026-10-08' };
		const rounds = appendRound([booked], technical, { on: TODAY });
		expect(currentRoundIndex(rounds, TODAY)).toBe(0);
		expect(currentRoundIndex(rounds, '2026-10-09')).toBe(0);
		expect(nextStep({ status: 'interviewing', interview_rounds: rounds }, '2026-10-09')).toEqual(
			expect.objectContaining({ label: 'Awaiting result', waiting: true })
		);
	});

	it('do not move them on when one more is planned behind those', () => {
		const done = [{ ...intro, current: true as const, done: true as const }, technical];
		expect(currentRoundIndex(appendRound(done, team, { on: TODAY }), TODAY)).toBe(0);
	});

	it('are what an invitation fills in, and a new round is added only without one', () => {
		const at = (rounds: InterviewRound[]) => currentRoundIndex(rounds, TODAY);
		const said = { kind: 'Technical', date: '2026-10-08' };

		const invited = inviteToRound(planned, said, TODAY);
		expect(invited.map((r) => [r.kind, r.date])).toEqual([
			['Intro', null],
			['Technical', '2026-10-08'],
			['Team', null]
		]);
		expect(at(invited)).toBe(1);

		// The one of the kind they named, or else the nearest.
		expect(at(inviteToRound(planned, { kind: 'Team' }, TODAY))).toBe(2);
		expect(inviteToRound(planned, { kind: 'Case' }, TODAY).map((r) => r.kind)).toEqual([
			'Intro',
			'Case',
			'Team'
		]);

		// Invited to the next one while this one is still to come.
		const booked = [{ ...planned[0], date: '2026-10-05' }, technical];
		expect(at(inviteToRound(booked, said, TODAY))).toBe(0);

		expect(inviteToRound([intro], said, TODAY)).toHaveLength(2);
		expect(inviteToRound([], said, TODAY)).toEqual([round(said)]);
	});

	it('keep the marker through the gate, on one round only', () => {
		expect(parseRounds([planned[0], { ...technical, current: true, done: true }])).toEqual({
			ok: true,
			rounds: [planned[0], { ...technical, done: true }]
		});
		expect(sameRounds(planned, markCurrentRound(planned, 1))).toBe(false);
	});
});

describe('changedRound', () => {
	const done = round({ date: '2026-09-20', done: true });

	it('is not done any more when it gets another day from today on', () => {
		expect(changedRound(done, { ...done, date: '2026-10-08' }, TODAY)).toEqual(
			round({ date: '2026-10-08' })
		);
	});

	it('stays done when its day is only put right, or is left as it was', () => {
		expect(changedRound(done, { ...done, date: '2026-09-21' }, TODAY).done).toBe(true);
		const early = round({ date: '2026-10-08' });
		expect(changedRound(early, { ...early, done: true }, TODAY).done).toBe(true);
	});
});

describe('roundName', () => {
	it('is the kind in full, their own words, or the number when nobody said', () => {
		const rounds = [
			round({ kind: 'Technical' }),
			round({ kind: 'Coffee with Robin' }),
			round(),
			round({ kind: 'Technical' })
		];
		expect(rounds.map((_, i) => roundName(rounds, i))).toEqual([
			'Technical interview',
			'Coffee with Robin',
			'Round 3',
			'Technical interview 2'
		]);
	});
});

describe('sameRounds', () => {
	it('compares field by field, whatever order the keys came back in', () => {
		// jsonb hands keys back in its own order, not the order they were written.
		const fromDatabase = JSON.parse(
			'[{"date":"2026-10-08","kind":"Intro","time":null,"with":null}]'
		);
		expect(sameRounds(fromDatabase, [round({ kind: 'Intro', date: '2026-10-08' })])).toBe(true);
		expect(sameRounds(fromDatabase, [round({ kind: 'Intro', date: '2026-10-09' })])).toBe(false);
		expect(sameRounds(fromDatabase, [])).toBe(false);
	});
});

describe('formatRoundWhen and describeNextStep', () => {
	it('write the day without a year, and the time on the applicant’s clock', () => {
		expect(formatRoundWhen('2026-10-08', '15:30')).toBe('Thu, Oct 8, 15:30');
		expect(formatRoundWhen('2026-10-08', '15:30', '12h')).toBe('Thu, Oct 8, 3:30 PM');
		expect(formatRoundWhen('2026-10-08', '00:05', '12h')).toBe('Thu, Oct 8, 12:05 AM');
		expect(formatRoundWhen('2026-10-08', null)).toBe('Thu, Oct 8');
		expect(formatRoundWhen(null, '15:30')).toBe('');
	});

	it('say whose move it is, and which round is booked', () => {
		expect(describeNextStep({ status: 'applying', status_step: 'Preparing' }, TODAY)).toEqual({
			lead: 'Now',
			text: 'Send application'
		});
		expect(describeNextStep({ status: 'applying', status_step: 'Applied' }, TODAY)).toEqual({
			lead: null,
			text: 'Awaiting response'
		});
		const interview_rounds = [
			round({ date: '2026-09-20' }),
			round({ date: '2026-10-08', time: '15:30' })
		];
		expect(describeNextStep({ status: 'interviewing', interview_rounds }, TODAY)).toEqual({
			lead: null,
			text: 'Scheduled for Thu, Oct 8, 15:30'
		});
		expect(describeNextStep({ status: 'rejected' }, TODAY)).toBeNull();
	});
});

// The comparison the assistant reads on every page, and the summaries that feed
// it, keeps what is in play and what they accepted. A job they have taken is the
// baseline for every other offer, so leaving it out as "finished" hid the terms
// they had set against it everywhere but its own page.
describe('the compared statuses', () => {
	it('keep every status still in play', () => {
		for (const { value } of statusOptions) {
			if (!isFinishedStatus(value)) expect(isComparedStatus(value), value).toBe(true);
		}
	});

	it('keep an accepted application, and leave out the rest of the finished ones', () => {
		expect(isComparedStatus('accepted')).toBe(true);
		expect(isComparedStatus('rejected')).toBe(false);
		expect(isComparedStatus('withdrawn')).toBe(false);
		expect(isComparedStatus('position_closed')).toBe(false);
	});

	it('let an accepted job go once its stage says it ended, and keep one with no stage as before', () => {
		expect(isComparedStatus('accepted', acceptedStages.signed)).toBe(true);
		expect(isComparedStatus('accepted', acceptedStages.started)).toBe(true);
		expect(isComparedStatus('accepted', acceptedStages.ended)).toBe(false);
		expect(isComparedStatus('accepted', null)).toBe(true);
		// The stage only ever lets an accepted job go; it never brings another ending in.
		expect(isComparedStatus('rejected', acceptedStages.started)).toBe(false);
	});
});

// "Applied" on the track, and the applied date the status writer fills in, both
// rest on this: every status past applying says the application went out, except
// the endings that can come first.
describe('canEndUnsent', () => {
	it('is the applicant stopping and the position closing, and no other status', () => {
		expect(statusOptions.filter(({ value }) => canEndUnsent(value)).map((o) => o.value)).toEqual([
			'withdrawn',
			'position_closed'
		]);
	});

	it('is only ever a way of finishing', () => {
		for (const { value } of statusOptions) {
			if (canEndUnsent(value)) expect(isFinishedStatus(value), value).toBe(true);
		}
	});
});
