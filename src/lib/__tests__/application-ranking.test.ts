/**
 * Tests for the order the pipeline lists put applications in.
 *
 * The one that matters most is `unsent draft beats idle negotiation`: it is the
 * deliberate departure from "furthest along on top", and it is the case that
 * makes the tiers worth having rather than a plain stage sort. If that test
 * ever has to be changed to make something else pass, the something else is
 * wrong.
 */
import { describe, expect, it } from 'vitest';
import type { InterviewRound } from '#lib/application-status.ts';
import {
	applicationTier,
	compareApplications,
	countGroups,
	daysQuiet,
	defaultSort,
	followUpAfterDays,
	GROUP_RULES,
	IDLE_AFTER_DAYS,
	hasUpcomingInterview,
	isFollowUpDue,
	isIdle,
	isInPlay,
	isSortKey,
	needsAction,
	offeredGroups,
	sectionHeadings,
	sortApplications,
	stageRank,
	tiers,
	type Rankable
} from '#lib/application-ranking.ts';

const DAY = '2026-09-06';

let nextId = 1;

function app(over: Partial<Rankable> = {}): Rankable {
	return {
		id: nextId++,
		status: 'applying',
		status_step: null,
		interview_rounds: null,
		snoozed_until: null,
		application_sent_date: null,
		last_activity: null,
		// Recent, so nothing has gone quiet unless a test makes it so.
		date_created: new Date('2026-09-01'),
		...over
	};
}

/** A sent application whose last activity was `days` before DAY. */
function quietFor(days: number, over: Partial<Rankable> = {}): Rankable {
	const at = new Date(Date.parse(`${DAY}T00:00:00Z`) - days * 86_400_000);
	return app({
		status: 'applying',
		status_step: 'Applied',
		application_sent_date: '2026-01-05',
		last_activity: at,
		...over
	});
}

function round(over: Partial<InterviewRound> = {}): InterviewRound {
	return { kind: null, date: null, time: null, with: null, ...over };
}

/** In interviewing, at round `n` (1-based), which is behind them: waiting on the result. */
function interviewed(n = 1): Partial<Rankable> {
	return {
		status: 'interviewing',
		interview_rounds: Array.from({ length: n }, (_, i) => round({ date: `2026-08-0${i + 1}` }))
	};
}

/** In interviewing, with round 1 booked on `date` (at `time`), still ahead of DAY. */
function booked(date: string, time: string | null = null): Partial<Rankable> {
	return { status: 'interviewing', interview_rounds: [round({ date, time })] };
}

/** In interviewing, invited to round 1 and not yet booked. */
const invited: Partial<Rankable> = { status: 'interviewing', interview_rounds: [round()] };

/** Ids in the order they come back, so expectations read as a sequence. */
function order(apps: Rankable[]): number[] {
	return sortApplications(apps, defaultSort, DAY).map((a) => a.id);
}

describe('applicationTier', () => {
	it('puts a next step of yours in the top tier', () => {
		expect(applicationTier(app({ status_step: 'Preparing' }), DAY)).toBe(tiers.action);
		expect(applicationTier(app(invited), DAY)).toBe(tiers.action);
		expect(applicationTier(app(booked('2026-09-10')), DAY)).toBe(tiers.action);
	});

	// Each with something from yesterday, so none of them has gone quiet: that is
	// the tier a waiting application crosses into, and these are about the line
	// between yours and theirs.
	it('treats a step that waits on the employer as waiting', () => {
		expect(applicationTier(quietFor(1), DAY)).toBe(tiers.waiting);
		expect(applicationTier(quietFor(1, interviewed(2)), DAY)).toBe(tiers.waiting);
		expect(
			applicationTier(
				quietFor(1, { status: 'negotiating', status_step: 'Counter-offer sent' }),
				DAY
			)
		).toBe(tiers.waiting);
	});

	it('treats a stage it does not know as waiting, not as needing you', () => {
		const custom = quietFor(1, { status: 'negotiating', status_step: 'Coffee with the CEO' });
		expect(applicationTier(custom, DAY)).toBe(tiers.waiting);
	});

	it('moves an interview from your move to theirs the day after it, on its own', () => {
		const interview = app({ ...booked('2026-09-08'), last_activity: '2026-09-05' });
		expect(applicationTier(interview, '2026-09-08')).toBe(tiers.action);
		expect(applicationTier(interview, '2026-09-09')).toBe(tiers.waiting);
	});

	it('keeps a snoozed application parked even with a step of yours open', () => {
		const parked = app({ status_step: 'Preparing', snoozed_until: '2026-10-01' });
		expect(applicationTier(parked, DAY)).toBe(tiers.snoozed);
	});

	it('ignores an elapsed snooze', () => {
		const back = app({ status_step: 'Preparing', snoozed_until: '2026-09-01' });
		expect(applicationTier(back, DAY)).toBe(tiers.action);
	});

	it('sinks a finished application whatever its stage still says', () => {
		for (const status of ['accepted', 'rejected', 'withdrawn']) {
			const done = app({ status, status_step: 'Preparing', interview_rounds: [round()] });
			expect(applicationTier(done, DAY)).toBe(tiers.finished);
		}
	});
});

describe('isFollowUpDue', () => {
	it('stays quiet inside the phase window and fires once past it', () => {
		expect(isFollowUpDue(quietFor(followUpAfterDays.applying - 1), DAY)).toBe(false);
		expect(isFollowUpDue(quietFor(followUpAfterDays.applying), DAY)).toBe(true);
	});

	it('gives each phase its own patience', () => {
		// 8 days of silence: ordinary after applying, overdue after an interview.
		expect(isFollowUpDue(quietFor(8), DAY)).toBe(false);
		expect(isFollowUpDue(quietFor(8, interviewed()), DAY)).toBe(true);
	});

	it('never nudges an unsent draft, which is in the top tier instead', () => {
		// Nobody to follow up with: the draft's next step is to send it.
		const draft = quietFor(29, { status_step: 'Preparing', application_sent_date: null });

		expect(isFollowUpDue(draft, DAY)).toBe(false);
		expect(applicationTier(draft, DAY)).toBe(tiers.action);
	});

	it('treats an old row with no applied date as sent once it is past Preparing', () => {
		const legacy = quietFor(30, { application_sent_date: null });
		expect(isFollowUpDue(legacy, DAY)).toBe(true);
	});

	it('does not argue with a snooze', () => {
		const parked = quietFor(90, { snoozed_until: '2026-12-01' });
		expect(isFollowUpDue(parked, DAY)).toBe(false);
		expect(applicationTier(parked, DAY)).toBe(tiers.snoozed);
	});

	it('does not nudge something that is already your move', () => {
		const yours = quietFor(29, invited);
		expect(isFollowUpDue(yours, DAY)).toBe(false);
		expect(applicationTier(yours, DAY)).toBe(tiers.action);
	});

	it('does not nudge a finished application', () => {
		expect(isFollowUpDue(quietFor(90, { status: 'rejected' }), DAY)).toBe(false);
	});
});

describe('what the overview counts', () => {
	const booked = (date: string): InterviewRound[] => [
		{ kind: 'Technical', date, time: null, with: null }
	];

	it('needs action: an unsent draft and a silent employer, not one still within its time', () => {
		expect(needsAction(app({ status_step: 'Preparing' }), DAY)).toBe(true);
		const sent = { status_step: 'Applied', application_sent_date: '2026-08-15' };
		expect(needsAction(app({ ...sent, last_activity: '2026-08-15' }), DAY)).toBe(true);
		expect(needsAction(app({ ...sent, last_activity: '2026-09-04' }), DAY)).toBe(false);
	});

	it('upcoming interview: today or later, and not on a snoozed application', () => {
		const at = (date: string, over: Partial<Rankable> = {}) =>
			hasUpcomingInterview(
				app({ status: 'interviewing', interview_rounds: booked(date), ...over }),
				DAY
			);
		expect(at(DAY)).toBe(true);
		expect(at('2026-09-05')).toBe(false);
		expect(at('2026-09-10', { snoozed_until: '2026-09-20' })).toBe(false);
	});

	it('has a list behind the interviews tile that holds the same applications', () => {
		const rule = GROUP_RULES.get('interviews')!;
		expect(rule(app({ status: 'interviewing', interview_rounds: booked(DAY) }), DAY)).toBe(true);
		// In the phase, with nothing booked: the tile does not count it either.
		expect(rule(app({ status: 'interviewing', interview_rounds: [] }), DAY)).toBe(false);
	});

	it.each(['__proto__', 'valueOf', 'constructor', 'made-up', 'all'])(
		'has no rule for a group called %s, so the list shows everything',
		(group) => {
			expect(GROUP_RULES.get(group)).toBeUndefined();
		}
	);
});

describe('the tabs of the list', () => {
	const booked: InterviewRound[] = [{ kind: 'Technical', date: DAY, time: null, with: null }];
	const mixed = () => [
		app({ status_step: 'Preparing' }),
		app({ status: 'interviewing', interview_rounds: booked }),
		quietFor(2),
		app({ status_step: 'Preparing', snoozed_until: '2026-09-20' }),
		app({ status: 'accepted' }),
		app({ status: 'rejected' }),
		app({ status: 'withdrawn' }),
		app({ status: 'position_closed' })
	];

	it('counts what each of them holds', () => {
		expect(countGroups(mixed(), DAY)).toEqual({
			all: 8,
			active: 3,
			action: 2,
			interviews: 1,
			snoozed: 1,
			quiet: 0,
			finished: 4
		});
	});

	it('holds a finished application under Finished only, even one still snoozed', () => {
		const over = app({ status: 'rejected', snoozed_until: '2026-09-20' });
		const { all, finished, ...rest } = countGroups([over], DAY);
		expect({ all, finished }).toEqual({ all: 1, finished: 1 });
		expect(Object.values(rest).every((n) => n === 0)).toBe(true);
	});

	it('offers none to somebody just starting', () => {
		expect(offeredGroups(countGroups([], DAY), 'all')).toEqual([]);
		expect(offeredGroups(countGroups([quietFor(1)], DAY), 'all')).toEqual([]);
	});

	it('offers the ones with something in them, and Active once it is not All again', () => {
		const start = [app({ status_step: 'Preparing' }), quietFor(1)];
		expect(offeredGroups(countGroups(start, DAY), 'all')).toEqual(['all', 'action']);
		const later = [...start, app({ status: 'rejected' })];
		expect(offeredGroups(countGroups(later, DAY), 'all')).toEqual([
			'all',
			'active',
			'action',
			'finished'
		]);
	});

	it('keeps the open one, empty or not', () => {
		expect(offeredGroups(countGroups([], DAY), 'interviews')).toEqual(['all', 'interviews']);
		expect(offeredGroups(countGroups([quietFor(1)], DAY), 'active')).toEqual(['all', 'active']);
	});

	it('moves one that has gone quiet out of Active and Needs Action', () => {
		const forgotten = app({ status_step: 'Preparing', date_created: new Date('2026-05-01') });
		expect(countGroups([forgotten], DAY)).toMatchObject({
			all: 1,
			active: 0,
			action: 0,
			quiet: 1,
			finished: 0
		});
	});

	it('heads the ones gone quiet and the finished ones in the smart order', () => {
		const list = sortApplications([...mixed(), quietFor(50), quietFor(60)], 'smart', DAY);
		expect([...sectionHeadings(list, DAY)]).toEqual([
			[4, 'Gone quiet'],
			[6, 'Finished']
		]);
	});

	it('heads the first section too when nothing is in play', () => {
		const list = sortApplications([app({ status: 'rejected' }), quietFor(50)], 'smart', DAY);
		expect([...sectionHeadings(list, DAY)]).toEqual([
			[0, 'Gone quiet'],
			[1, 'Finished']
		]);
	});

	it('draws no heading over a list of one kind', () => {
		expect(
			sectionHeadings([app({ status: 'rejected' }), app({ status: 'accepted' })], DAY)
		).toEqual(new Map());
		expect(sectionHeadings([quietFor(50)], DAY).size).toBe(0);
		expect(sectionHeadings([app(), app()], DAY).size).toBe(0);
		expect(sectionHeadings([], DAY).size).toBe(0);
	});
});

describe('isIdle', () => {
	it('starts at the limit, for a draft as much as for one that was sent', () => {
		expect(isIdle(quietFor(IDLE_AFTER_DAYS - 1), DAY)).toBe(false);
		expect(isIdle(quietFor(IDLE_AFTER_DAYS), DAY)).toBe(true);
		const draft = { status_step: 'Preparing', application_sent_date: null };
		expect(applicationTier(quietFor(IDLE_AFTER_DAYS, draft), DAY)).toBe(tiers.idle);
	});

	it('leaves room for the nudge to follow up first', () => {
		for (const days of Object.values(followUpAfterDays)) {
			expect(days).toBeLessThan(IDLE_AFTER_DAYS);
		}
	});

	it('counts the applicant working on it, not only activity', () => {
		expect(isIdle(quietFor(90, { last_worked_on: '2026-09-01' }), DAY)).toBe(false);
	});

	it('gives one back from a snooze its month', () => {
		expect(isIdle(quietFor(90, { snoozed_until: '2026-09-01' }), DAY)).toBe(false);
		expect(isIdle(quietFor(90, { snoozed_until: '2026-07-01' }), DAY)).toBe(true);
	});

	it('never while an interview is booked, and counts from the last one held', () => {
		expect(isIdle(quietFor(90, booked('2026-10-20')), DAY)).toBe(false);
		expect(isIdle(quietFor(90, booked('2026-09-01')), DAY)).toBe(false);
		expect(isIdle(quietFor(90, booked('2026-07-01')), DAY)).toBe(true);
	});

	it('never a snoozed or finished one', () => {
		expect(isIdle(quietFor(90, { snoozed_until: '2026-12-01' }), DAY)).toBe(false);
		expect(isIdle(quietFor(90, { status: 'withdrawn' }), DAY)).toBe(false);
	});
});

describe('daysQuiet', () => {
	it('counts whole days, not 24-hour periods', () => {
		const lateYesterday = app({ last_activity: '2026-09-05T23:30:00Z' });
		expect(daysQuiet(lateYesterday, DAY)).toBe(1);
	});

	it('falls back to the creation date', () => {
		expect(daysQuiet(app({ last_activity: null, date_created: new Date(DAY) }), DAY)).toBe(0);
	});

	it('answers null rather than 0 when there is nothing to count from', () => {
		expect(daysQuiet(app({ last_activity: null, date_created: null }), DAY)).toBeNull();
	});
});

describe('isInPlay', () => {
	it.each(['draft', 'preparing', 'sent', 'offered'])(
		'keeps an open application with the old status %s in the Active tab',
		(status) => {
			expect(isInPlay(app({ status }), DAY)).toBe(true);
			expect(countGroups([app({ status })], DAY)).toMatchObject({ all: 1, active: 1 });
		}
	);

	it('leaves out what has an ending', () => {
		expect(isInPlay(app({ status: 'rejected' }), DAY)).toBe(false);
	});
});

describe('stageRank', () => {
	it('orders the phases without letting them interleave', () => {
		// The last step of a phase still sits below the first step of the next.
		expect(stageRank(app({ status_step: 'Applied' }), DAY)).toBeLessThan(
			stageRank(app(invited), DAY)
		);
		expect(stageRank(app(interviewed(5)), DAY)).toBeLessThan(
			stageRank(app({ status: 'negotiating', status_step: 'Offer received' }), DAY)
		);
	});

	it('refines interviewing by the round reached, so a third interview outranks a first', () => {
		expect(stageRank(app(interviewed(3)), DAY)).toBeGreaterThan(
			stageRank(app(interviewed(1)), DAY)
		);
	});

	it('counts the round the application is at, not every round booked', () => {
		// Two rounds booked at once: the application is at the first of them.
		const twoBooked = app({
			status: 'interviewing',
			interview_rounds: [
				round({ date: '2026-08-01' }),
				round({ date: '2026-09-08' }),
				round({ date: '2026-09-10' })
			]
		});
		expect(stageRank(twoBooked, DAY)).toBe(stageRank(app(interviewed(2)), DAY));
	});

	it('refines the other phases by the stage', () => {
		expect(
			stageRank(app({ status: 'negotiating', status_step: 'Contract review' }), DAY)
		).toBeGreaterThan(
			stageRank(app({ status: 'negotiating', status_step: 'Offer received' }), DAY)
		);
	});

	it('maps the legacy statuses through the stepper phases', () => {
		expect(stageRank(app({ status: 'sent' }), DAY)).toBe(
			stageRank(app({ status: 'applying' }), DAY)
		);
		expect(stageRank(app({ status: 'preparing' }), DAY)).toBe(
			stageRank(app({ status: 'applying' }), DAY)
		);
		expect(stageRank(app({ status: 'offered' }), DAY)).toBe(
			stageRank(app({ status: 'negotiating' }), DAY)
		);
	});

	it('scores an unlisted step at the start of its phase, not the end', () => {
		const custom = stageRank(
			app({ status: 'negotiating', status_step: 'Coffee with the CEO' }),
			DAY
		);
		expect(custom).toBe(
			stageRank(app({ status: 'negotiating', status_step: 'Offer received' }), DAY)
		);
		// Inside its own phase at either end, never spilling into a neighbouring one.
		expect(custom).toBeLessThan(
			stageRank(app({ status: 'negotiating', status_step: 'Counter-offer sent' }), DAY)
		);
		expect(custom).toBeGreaterThan(stageRank(app(interviewed(9)), DAY));
	});
});

describe('the tiers', () => {
	it('unsent draft beats idle negotiation', () => {
		// The whole reason stage is the second key and not the first: a negotiation
		// waiting on the employer needs nothing today, and the draft nobody has
		// sent is the only row with work outstanding.
		const draft = app({ status: 'applying', status_step: 'Preparing' });
		const negotiating = app({ status: 'negotiating', status_step: 'Counter-offer sent' });

		expect(order([negotiating, draft])).toEqual([draft.id, negotiating.id]);
	});

	it('orders the six tiers', () => {
		const finished = app({ status: 'rejected' });
		const snoozed = app({ ...invited, snoozed_until: '2026-10-01' });
		const waiting = quietFor(2, interviewed());
		const idle = quietFor(40);
		const quiet = quietFor(20);
		const needsYou = app({ status: 'applying', status_step: 'Preparing' });

		expect(order([finished, idle, snoozed, waiting, quiet, needsYou])).toEqual([
			needsYou.id,
			quiet.id,
			waiting.id,
			snoozed.id,
			idle.id,
			finished.id
		]);
	});

	it('lifts a stale application above a fresher one further along', () => {
		// The inversion the quiet tier exists for. Under a plain stage sort the
		// interview wins; but it is two days into a normal wait and needs nothing,
		// while the application has heard nothing for three weeks.
		const freshInterview = quietFor(2, interviewed());
		const staleApplication = quietFor(21);

		expect(order([freshInterview, staleApplication])).toEqual([
			staleApplication.id,
			freshInterview.id
		]);
	});

	it('orders the quiet tier longest-silent first, inverting the waiting tier', () => {
		const quieter = quietFor(28);
		const quiet = quietFor(20);

		expect(order([quiet, quieter])).toEqual([quieter.id, quiet.id]);

		// The same two facts, one side of the threshold down, come back the other
		// way round: nothing is owed, so recent activity leads.
		const recent = quietFor(3);
		const older = quietFor(10);
		expect(order([older, recent])).toEqual([recent.id, older.id]);
	});

	it('still ranks stage above silence inside the quiet tier', () => {
		const longQuietApplication = quietFor(28);
		const shortQuietInterview = quietFor(10, interviewed());

		expect(order([longQuietApplication, shortQuietInterview])).toEqual([
			shortQuietInterview.id,
			longQuietApplication.id
		]);
	});

	it('keeps drafts from squatting above an interview inside the top tier', () => {
		const draft = app({ status: 'applying', status_step: 'Preparing' });
		const interview = app(invited);

		expect(order([draft, interview])).toEqual([interview.id, draft.id]);
	});

	it('orders the top tier by booking once the stage ties, soonest first', () => {
		const later = app(booked('2026-09-20'));
		const sooner = app(booked('2026-09-08', '14:00'));
		const soonest = app(booked('2026-09-08', '09:30'));
		const unbooked = app(invited);

		expect(order([unbooked, later, sooner, soonest])).toEqual([
			soonest.id,
			sooner.id,
			later.id,
			unbooked.id
		]);
	});

	it('orders the waiting tier by stage, then by last activity', () => {
		// All three inside their phase windows, so none of them has crossed into
		// the quiet tier and stage still leads.
		const olderInterview = quietFor(5, interviewed());
		const newerInterview = quietFor(1, interviewed());
		const newerApplying = quietFor(1);

		expect(order([olderInterview, newerApplying, newerInterview])).toEqual([
			newerInterview.id,
			olderInterview.id,
			newerApplying.id
		]);
	});

	it('sinks the quieter of two applications while nothing is owed', () => {
		// The owner's case, on the near side of the threshold: nothing has happened on
		// either, neither is overdue a nudge yet, so the staler one goes down.
		// Past the threshold this order inverts; see the quiet-tier tests.
		const silent = quietFor(10);
		const replied = quietFor(1);

		expect(order([silent, replied])).toEqual([replied.id, silent.id]);
	});

	it('brings the soonest-returning snooze back first', () => {
		const later = app({ status: 'applying', snoozed_until: '2026-12-01' });
		const sooner = app({ status: 'applying', snoozed_until: '2026-09-10' });

		expect(order([later, sooner])).toEqual([sooner.id, later.id]);
	});

	it('orders finished applications by last activity alone', () => {
		const old = app({ status: 'rejected', last_activity: new Date('2026-03-01') });
		const recent = app({ status: 'accepted', last_activity: new Date('2026-09-01') });

		expect(order([old, recent])).toEqual([recent.id, old.id]);
	});
});

describe('last activity', () => {
	it('falls back to the creation date when nothing has been derived', () => {
		// Two unsent drafts: the same tier and stage, so activity decides.
		const older = app({ last_activity: null, date_created: new Date('2026-05-01') });
		const newer = app({ last_activity: null, date_created: new Date('2026-08-01') });

		expect(order([older, newer])).toEqual([newer.id, older.id]);
	});

	it('accepts a date string as well as a Date', () => {
		const a = quietFor(1, { last_activity: '2026-09-05' });
		const b = quietFor(3, { last_activity: '2026-09-03' });

		expect(order([b, a])).toEqual([a.id, b.id]);
	});
});

describe('stability', () => {
	it('breaks a total tie deterministically, newest id first', () => {
		const first = app({ status_step: 'Applied' });
		const second = app({ status_step: 'Applied' });

		expect(compareApplications(first, second, DAY)).toBeGreaterThan(0);
		expect(order([first, second])).toEqual([second.id, first.id]);
	});

	it('does not reorder the input array', () => {
		const rows = [app({ status: 'rejected' }), app({ status_step: 'Preparing' })];
		const before = rows.map((r) => r.id);

		sortApplications(rows, defaultSort, DAY);

		expect(rows.map((r) => r.id)).toEqual(before);
	});
});

describe('the other orders', () => {
	it('sorts by last activity, ignoring the tiers', () => {
		const finishedButRecent = app({ status: 'rejected', last_activity: new Date('2026-09-05') });
		const liveButStale = app({ ...invited, last_activity: new Date('2026-04-05') });

		const ids = sortApplications([liveButStale, finishedButRecent], 'activity', DAY).map(
			(a) => a.id
		);
		expect(ids).toEqual([finishedButRecent.id, liveButStale.id]);
	});

	it('sorts by creation date, newest first', () => {
		const old = app({ date_created: new Date('2026-01-01') });
		const recent = app({ date_created: new Date('2026-09-01') });

		const ids = sortApplications([old, recent], 'created', DAY).map((a) => a.id);
		expect(ids).toEqual([recent.id, old.id]);
	});

	it('recognises only the orders it offers', () => {
		expect(isSortKey('smart')).toBe(true);
		expect(isSortKey('activity')).toBe(true);
		expect(isSortKey('created')).toBe(true);
		expect(isSortKey('date_updated')).toBe(false);
		expect(isSortKey(null)).toBe(false);
	});
});
