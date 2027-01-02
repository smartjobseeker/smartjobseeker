/**
 * Moving an application through its stages and interview rounds.
 */
import { db } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { applications } from '#lib/server/db/schema.ts';
import { describeFieldChanges } from '../field-changes';
import { today } from '#lib/application-records.ts';
import {
	changedRound,
	currentRoundIndex,
	formatRoundWhen,
	inviteToRound,
	getStatusLabel,
	getStepperPhase,
	isFinishedStatus,
	nextStep,
	parseRounds,
	roundKindValues,
	sameRounds,
	stageLabel,
	stepsByStatus,
	stepsFor,
	type InterviewRound
} from '#lib/application-status.ts';
import {
	applicationStatusError,
	describeNextStepForModel,
	describeRoundsForModel,
	revertApplicationStatus,
	saysSent,
	settableStatuses,
	settleStatusChange,
	writeApplicationStatus
} from '#lib/server/applications/status.ts';
import {
	leftUnmarkedNote,
	sentMarksToMake,
	storedSentMarks
} from '#lib/server/texts/version-marks.ts';
import { profileToday } from '#lib/server/profile/timezone.ts';
import type { CapabilityDef } from './types';
import { resolveApplicationTarget, ownsApplication, sendOptions } from './applications';

/* ------------------------------------------------------------------ *
 * update_application_status
 * ------------------------------------------------------------------ */

/**
 * The vocabulary, rendered from the same tables the editor offers.
 *
 * Written out rather than described, because "pick a sensible stage" produces a
 * new label every time and the pipeline groups on these: one invented stage is
 * a stage of one. Built from `stepsByStatus` and `roundKinds` so that the list
 * a model is held to and the list a person is offered cannot drift apart.
 */
const STATUS_VOCABULARY = `Stages, by status:
${Object.entries(stepsByStatus)
	.map(([status, steps]) => `  ${status}: ${steps.join(', ')}`)
	.join('\n')}
Round kinds: ${roundKindValues.join(', ')}`;

/** The state this capability reads and writes, as `current` reports it. */
interface StatusFields {
	status: string;
	status_step: string | null;
	interview_rounds: InterviewRound[];
}

/** The fields that describe one round, and the column of the round each one sets. */
const ROUND_FIELDS = {
	round_kind: 'kind',
	round_date: 'date',
	round_time: 'time',
	round_with: 'with'
} as const satisfies Record<string, keyof InterviewRound>;

function statusFieldsOf(values: Record<string, unknown>): StatusFields {
	return {
		status: String(values.status ?? ''),
		status_step: (values.status_step as string | null) ?? null,
		interview_rounds: Array.isArray(values.interview_rounds)
			? (values.interview_rounds as InterviewRound[])
			: []
	};
}

/** Whether a proposal says anything about a round. */
function sendsRound(fields: Record<string, unknown>): boolean {
	return fields.new_round === true || Object.keys(ROUND_FIELDS).some((field) => field in fields);
}

/**
 * What the application will say once this proposal is applied.
 *
 * Two rules make it more than a merge. **A stage belongs to the status it was
 * reached in**, so an unproposed stage is dropped whenever the status moves, as
 * the editor's phase buttons drop it. And **a round is added only when asked
 * for**, or when the application has none yet: otherwise the round fields change
 * the round it is at, which is how "the interview moved to Friday" is said.
 * The rest (no stage in interviewing, rounds kept past it, round 1 on the way
 * in) is `settleStatusChange`, the same rules the editor's writes go through.
 */
function nextStatusFields(
	fields: Record<string, unknown>,
	current: Record<string, unknown>
): StatusFields {
	const before = statusFieldsOf(current);
	const status = 'status' in fields ? String(fields.status ?? '') : before.status;
	const moved = status !== before.status;
	const step =
		'status_step' in fields
			? ((fields.status_step as string | null) ?? null)
			: moved
				? null
				: before.status_step;

	let rounds = before.interview_rounds.map((round) => ({ ...round }));
	if (sendsRound(fields)) {
		const patch: Partial<InterviewRound> = {};
		for (const [field, column] of Object.entries(ROUND_FIELDS)) {
			if (field in fields) patch[column] = (fields[field] as string | null) ?? null;
		}
		const at = currentRoundIndex(rounds, today());
		if (fields.new_round === true || at === -1) {
			rounds = inviteToRound(rounds, patch);
		} else rounds[at] = changedRound(rounds[at], { ...rounds[at], ...patch });
	}

	const settled = settleStatusChange({ status, step, rounds });
	return {
		status: settled.status,
		status_step: settled.step,
		interview_rounds: settled.rounds
	};
}

/** The rounds as the card writes them: "1. Intro, Thu, Oct 8, 15:30 · 2. Technical". */
function describeRoundsForCard(rounds: InterviewRound[]): string {
	return rounds
		.map((round, i) => {
			const when = formatRoundWhen(round.date, round.time);
			return `${i + 1}. ${[round.kind ?? 'Round', when, round.with].filter(Boolean).join(', ')}`;
		})
		.join(' · ');
}

/** One line on the timeline beside the move, not an account of what happened. */
const MAX_STATUS_NOTE = 300;

/**
 * Move the application through the pipeline, and record the move.
 *
 * ## Why this is not part of `edit_application_details`
 *
 * That one patches three columns nobody reads but the details card. This writes
 * the column every list filters on, the board groups by and the comparison
 * spine sorts by, and it appends to `application_status_log`, which the
 * activity tab reads as a chronology of what happened. Two writes with the same
 * shape and nothing else in common: one is a correction, the other is an
 * assertion that the world moved.
 *
 * ## Rounds as flat fields
 *
 * The rounds are a list, and a model asked to send the whole list back drops
 * and rewords what it was not asked about, which is how whole-text rewrites
 * lose a tenth of their content. So it never sends the list: `new_round` and
 * four round fields say "add one" or "change the one it is at", and the list
 * itself is only ever shown to it.
 *
 * ## Which moves need a person, and which do not
 *
 * `tierForWrite` would grade every one of them Tier 2, because `status` is
 * `notNull` with a default and so is never blank. That is the overwrite rule
 * doing its job on a column it was not written for: a status is a state, not
 * authored content, and moving one is undone with a click and visible the
 * moment it happens, which is precisely what Tier 1 says its protection is.
 *
 * So `tierFor` splits it. A move that leaves the application live (applying,
 * interviewing, negotiating, a new round, a new date) is Tier 1: written
 * directly on a `write` key, logged, notified, undoable. The statuses that
 * FINISH it are not, because they take it off the board the applicant works
 * from and each one is a claim about what somebody else did.
 * "You were rejected" is worth a person reading before it lands; "they booked
 * a second interview" is worth a notification.
 */
export const updateApplicationStatus: CapabilityDef = {
	title: "Update the application's status",
	resolve: resolveApplicationTarget,
	authorize: ownsApplication,
	current: async (target) => {
		const app = await db.query.applications.findFirst({
			where: eq(applications.id, target.id),
			columns: { status: true, status_step: true, interview_rounds: true }
		});
		return {
			status: app?.status ?? null,
			status_step: app?.status_step ?? null,
			interview_rounds: app?.interview_rounds ?? []
		};
	},
	/**
	 * The rounds one per line, with where each stands today, and the next step
	 * as the cards work it out. The default rendering would print the list as
	 * `[object Object]`, and a model cannot say "change the round it is at"
	 * without being told which round that is.
	 */
	renderState: (current) => {
		const state = statusFieldsOf(current);
		const on = today();
		const rounds = describeRoundsForModel(state.interview_rounds, on);
		return `Current values:

  - status: ${state.status || '(not set)'}
  - status_step: ${state.status_step ?? '(not set)'}
  - stage: ${stageLabel(state, on) ?? '(none)'}
  - next step: ${describeNextStepForModel(nextStep(state, on))}
  - interview rounds:${rounds ? `\n${rounds.replace(/^/gm, '      ')}` : ' (none)'}`;
	},
	fields: {
		status: 'string',
		status_step: 'string',
		new_round: 'boolean',
		round_kind: 'string',
		// Strings checked in `validate`, not the `date` kind: that one turns an
		// unreadable value into null, which on a reschedule would clear the date
		// the round already had rather than refuse the call.
		round_date: 'string',
		round_time: 'string',
		round_with: 'string',
		status_note: 'string'
	},
	// The fields are one state: a stage or a round field means nothing apart from
	// the status it is sent with, so none may be narrowed away as "unchanged".
	writesOneState: true,
	tierFor: (fields, current) => {
		const next = nextStatusFields(fields, current);
		const before = statusFieldsOf(current);
		// Into an ending is the move that closes it. A stage move within one (a job
		// they hold marked Started or Ended) leaves it where it is.
		if (!isFinishedStatus(next.status) || next.status === before.status) {
			return {
				tier: 1,
				reason:
					next.status === before.status && isFinishedStatus(next.status)
						? 'Moving the stage of a job they have taken is undone with one click.'
						: 'Moving an application through the pipeline is undone with one click.'
			};
		}
		return {
			tier: 2,
			reason:
				`Marking an application "${getStatusLabel(next.status)}" closes it and takes ` +
				`it off their active list.`
		};
	},
	/**
	 * The card in labels and in the state it leads to, not in the fields sent. A
	 * proposal says "new round, Technical, the 13th"; what the applicant has to
	 * approve is the list of rounds that results, beside the one there now.
	 *
	 * Labels, not stored values: asked to approve "interviewing → rejected", the
	 * applicant was reading the one word the "Not selected" label exists to
	 * avoid, on the surface built for reading closely.
	 *
	 * The rounds are on the card only when the proposal said something about
	 * them, so a before-image recorded before rounds existed never shows a list
	 * appearing from nowhere.
	 */
	describeChanges: (fields, previous) => {
		const next = nextStatusFields(fields, previous);
		const shown = (state: StatusFields) => ({
			status: getStatusLabel(state.status),
			status_step: state.status_step,
			interview_rounds: describeRoundsForCard(state.interview_rounds)
		});
		// What was sent, read as the state it leads to. A stage cleared because the
		// status moved is implied by the move and left off, as before rounds.
		const names = [
			...('status' in fields ? ['status'] : []),
			...('status_step' in fields ? ['status_step'] : []),
			...(sendsRound(fields) ? ['interview_rounds'] : [])
		];
		return [
			...describeFieldChanges(names, shown(next), shown(statusFieldsOf(previous))),
			...describeFieldChanges(['status_note'], fields, {})
		];
	},
	contract: `Where this application stands, which moves it between the user's lists.
Propose it when they say something HAPPENED, not what they hope or plan.

- "status" is exactly one of: ${settableStatuses.join(', ')}.
  "rejected" is the employer saying no, "withdrawn" the applicant stopping,
  "position_closed" the job going away with nobody deciding about them (a
  posting gone before they applied, a role cancelled or frozen); one gone AFTER
  they applied ends nothing: keep the status. Never guess which one: ask. Say
  the labels they know, not the values: "${getStatusLabel('rejected')}", "${getStatusLabel('withdrawn')}", "${getStatusLabel('position_closed')}".
- "status_step" is the stage, for applying, negotiating and accepted, from the
  lists below. Interviewing has rounds instead; other endings have neither.
  Accepted's stages are the job's own. A job that ended is still accepted: the
  application succeeded; "withdrawn" is stopping an APPLICATION, never a job
  held.
- Interview rounds are numbered in order. "new_round": true starts the next
  one; without it the round fields change the round it is at (a reschedule).
  Moving into interviewing starts round 1. "round_kind" is one of the kinds
  below (a first non-technical talk: "Intro"), "round_date" YYYY-MM-DD and
  "round_time" HH:MM once booked (leave both out until then), "round_with" who
  it is with, as they said it ("Anna, CTO"). A round behind them needs nothing:
  the next day it reads as waiting for the result.
- "status_note" is one short line saying why it moved, shown on the timeline
  ("recruiter called after the technical"). It goes WITH a move; on its own it
  is refused. Anything longer is an activity entry.

Changing the status clears the stage unless you send a new one: a stage belongs
to the status it was reached in. The rounds stay.

${STATUS_VOCABULARY}

Never invent a stage or kind: use the closest and say which.`,
	validate: (fields, current) => {
		const next = nextStatusFields(fields, current);
		const phase = getStepperPhase(next.status);

		if ('status' in fields) {
			const problem = applicationStatusError(next.status);
			if (problem) return { ok: false, error: problem };
		}

		if (isFinishedStatus(next.status) && sendsRound(fields)) {
			return {
				ok: false,
				error:
					`"${next.status}" finishes the application, so it takes no round. Leave ` +
					`new_round and the round_ fields out.`
			};
		}

		if (sendsRound(fields) && phase !== 'interviewing') {
			return {
				ok: false,
				error:
					`Rounds belong to interviewing, and "${next.status}" is not. Leave new_round ` +
					`and the round_ fields out, or move it to interviewing with them.`
			};
		}

		// Only what this proposal SENT is checked against the vocabulary. A stage
		// or a kind carried over from the row may be one the applicant typed
		// themselves (the editor offers "Custom…"), and refusing a proposal over a
		// label nobody proposed would make this stricter than the form it mirrors.
		const steps = stepsFor(next.status);
		if (fields.status_step && !steps.includes(String(fields.status_step))) {
			return {
				ok: false,
				error: steps.length
					? `"${String(fields.status_step)}" is not a stage of "${next.status}". Use one of: ${steps.join(', ')}.`
					: phase === 'interviewing'
						? 'Interviewing has rounds, not stages. Leave status_step out and describe the ' +
							'round with round_kind, round_date, round_time and round_with.'
						: `"${next.status}" has no stages. Leave status_step out, or send it as null.`
			};
		}

		if (fields.round_kind && !roundKindValues.includes(String(fields.round_kind))) {
			return {
				ok: false,
				error: `"${String(fields.round_kind)}" is not a round kind. Use one of: ${roundKindValues.join(', ')}.`
			};
		}

		// The same reading the editor's writes get, so a date or a time a person
		// could not save is one a model cannot propose either.
		const rounds = parseRounds(next.interview_rounds);
		if (!rounds.ok) return { ok: false, error: rounds.error };

		const note = fields.status_note;
		if (typeof note === 'string' && note.length > MAX_STATUS_NOTE) {
			return {
				ok: false,
				error:
					`status_note is one line on the timeline, not the account of what happened ` +
					`(${note.length} characters, limit ${MAX_STATUS_NOTE}). The rest belongs in ` +
					`an activity entry.`
			};
		}

		// A note annotates a move; it is not a thing of its own. Without this, a
		// proposal carrying only `status_note` writes a timeline row saying the
		// application went from "applying" to "applying", and it does so at Tier
		// 1, because a note has no current value to be replacing. Something worth
		// recording on its own is an activity entry.
		const before = statusFieldsOf(current);
		if (
			next.status === before.status &&
			next.status_step === before.status_step &&
			sameRounds(next.interview_rounds, before.interview_rounds)
		) {
			return {
				ok: false,
				error:
					'Nothing about the status is changing, so there is no move for a note to ' +
					'go on. Something worth recording on its own is an activity entry: use ' +
					'add_activity_record.'
			};
		}

		return { ok: true };
	},
	apply: async (target, fields, current, actor, context) => {
		const next = nextStatusFields(fields, current);
		const note = typeof fields.status_note === 'string' ? fields.status_note.trim() : '';
		// Read the way `validate` read them, which also pads a time typed as 9:30.
		const rounds = parseRounds(next.interview_rounds);
		if (!rounds.ok) throw new Error(rounds.error);
		const written = await writeApplicationStatus(
			target.id,
			actor.profileId,
			{
				status: next.status,
				step: next.status_step,
				rounds: rounds.rounds,
				description: note || null
			},
			{
				...sendOptions(context),
				today: saysSent({ status: next.status, step: next.status_step })
					? await profileToday(actor.profileId)
					: undefined
			}
		);
		if (!written) throw new Error('That application no longer exists.');
	},

	/**
	 * The whole state, not only the fields proposed.
	 *
	 * `apply` writes more than it was asked to (an unproposed stage is cleared
	 * when the status moves, round 1 appears on the way into interviewing), so
	 * the default before-image would record the status alone, and an undo would
	 * put that back with the stage still missing. The rule that makes this
	 * capability more than a patch is the same rule that makes it need its own
	 * before-image. A move that fills in the sent date also says what it marks
	 * sent with it, which is all an undo may take back.
	 */
	beforeImage: async (target, current, actor, fields, context) => {
		const app = await db.query.applications.findFirst({
			where: eq(applications.id, target.id),
			columns: { application_sent_date: true }
		});
		const next = nextStatusFields(fields, current);
		return !app?.application_sent_date && saysSent({ status: next.status, step: next.status_step })
			? {
					...current,
					sent_marks: await sentMarksToMake(
						target.id,
						await profileToday(actor.profileId),
						sendOptions(context)
					)
				}
			: { ...current };
	},

	leftoverNote: (previous) => leftUnmarkedNote(previous.sent_marks),

	revert: async (target, previous, actor) => {
		if (typeof previous?.status !== 'string' || previous.status === '') {
			throw new Error('update_application_status recorded no status this can put back');
		}
		const restored = await revertApplicationStatus(target.id, actor.profileId, {
			status: previous.status,
			step: (previous.status_step as string | null) ?? null,
			// Absent from a before-image recorded before rounds existed, which keeps
			// the rounds there now rather than clearing them.
			rounds: Array.isArray(previous.interview_rounds)
				? (previous.interview_rounds as InterviewRound[])
				: undefined,
			sentMarks: storedSentMarks(previous.sent_marks),
			description: null
		});
		if (!restored) throw new Error('That application no longer exists.');
	}
};
