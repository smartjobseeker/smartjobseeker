/**
 * How well a job fits what someone wants, next to how well they fit the job.
 *
 * The match score answers the second question only: it reads the profile, never
 * pay, and hardly looks at place. So a perfect skill match at a third of
 * someone's rate stood at 100%, above the jobs they would take. The preference
 * fit is the other half, worked out in code from Job Preferences, Salary Prep and
 * the posting (server/job/preference-fit-store.ts), and the total a list shows
 * and sorts on is one times the other: `job_matches.total_score`.
 *
 * Multiplied, not averaged: an average lets a perfect skill match make up for
 * pay nobody would accept. Each part is a share from 0 to 1 the same way, so
 * two problems cost more than one.
 *
 * A part the posting says nothing about is null and costs a little
 * (`UNKNOWN_FIT`), so of two equal jobs the one that says it pays the ask
 * stands above the one that keeps quiet. Only a little: about half of all
 * postings state no pay, and a real misfit has to cost far more than silence.
 */

import { payFloor } from '#lib/salary/pay-fit.ts';

export type PreferenceKey = 'pay' | 'location' | 'work_mode' | 'job_type' | 'level';

export interface PreferencePart {
	key: PreferenceKey;
	/** 1 fits, lower costs the total that share, null when the posting does not say (`UNKNOWN_FIT`). */
	fit: number | null;
	/**
	 * Why, in a few words ("Pays 29% of your ask"); null when there is nothing to
	 * add. A location's note names the place itself, so it stands alone; the
	 * others go beside the job's own value.
	 */
	note: string | null;
}

export const PREFERENCE_LABELS: Record<PreferenceKey, string> = {
	pay: 'Pay',
	location: 'Location',
	work_mode: 'Work mode',
	job_type: 'Job type',
	level: 'Level'
};

/** What a part the posting does not state leaves of the total: pay is the one worth knowing most. */
export const UNKNOWN_FIT: Record<PreferenceKey, number> = {
	pay: 0.9,
	location: 0.95,
	work_mode: 0.95,
	job_type: 0.98,
	level: 0.98
};

/** The least a job with a score keeps, so a bad fit sinks it and never empties it. */
const LOWEST_FIT = 10;

/** The least pay alone can leave. */
const LOWEST_PAY = 0.15;

/**
 * How fast pay below the ask costs: the shortfall under the tolerated floor to
 * this power. Straight proportion is too kind, since 30% under the ask is not
 * a job that is 78% right. With a tolerance of 10%, 70% of the ask leaves
 * 0.53, 60% leaves 0.36 and half of it 0.23.
 */
const PAY_POWER = 2.5;

/** What each kind of misfit leaves of the total. */
export const LOCATION_FIT = {
	/**
	 * Remote, but listed for a country out of reach. Often only the office, so a
	 * little: choosing between pairs of real jobs, a job seeker took one over a
	 * job within reach with a lower match score far more often than not.
	 */
	remoteAbroad: 0.85,
	/** Hybrid or on-site in the right country, outside the radius. */
	tooFar: 0.4,
	/** Hybrid or on-site in a country out of reach. */
	abroad: 0.2
} as const;

/** A work mode, job type or level they did not ask for. */
export const MISS_FIT = 0.4;

/** Pay against the ask: `ratio` is `job_matches.pay_ratio`. */
export function payPart(ratio: number | null, tolerancePct: number): PreferencePart {
	if (ratio == null) return { key: 'pay', fit: null, note: null };
	if (ratio >= 1) return { key: 'pay', fit: 1, note: null };
	const note = `Pays ${Math.min(99, Math.round(ratio * 100))}% of your ask`;
	const floor = payFloor(tolerancePct);
	if (ratio >= floor) return { key: 'pay', fit: 1, note };
	const fit = Math.max(LOWEST_PAY, (ratio / floor) ** PAY_POWER);
	return { key: 'pay', fit: Math.round(fit * 100) / 100, note };
}

/** All parts as one number from 10 to 100, or null for someone who set no preferences. */
export function combinePreferences(parts: PreferencePart[]): number | null {
	if (parts.length === 0) return null;
	const product = parts.reduce((fit, p) => fit * (p.fit ?? UNKNOWN_FIT[p.key]), 1);
	return Math.max(LOWEST_FIT, Math.round(product * 100));
}

/** What fits first, then what does not, then what the posting leaves out. */
export function inReadingOrder(parts: PreferencePart[]): PreferencePart[] {
	const rank = (p: PreferencePart) => (p.fit === null ? 2 : p.fit < 1 ? 1 : 0);
	return [...parts].sort((a, b) => rank(a) - rank(b));
}

/** Whether two stored lists of parts say the same. jsonb does not keep key order. */
export function sameParts(a: PreferencePart[] | null, b: PreferencePart[] | null): boolean {
	if (!a || !b) return a === b;
	return (
		a.length === b.length &&
		a.every((p, i) => p.key === b[i].key && p.fit === b[i].fit && p.note === b[i].note)
	);
}
