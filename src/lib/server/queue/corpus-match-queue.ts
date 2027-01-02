/**
 * Corpus match queue
 *
 * One BullMQ job per profile per night: pick up to the profile's share of its
 * account's daily jobs from the career-site postings (`ats_postings`) and import
 * them for the matcher as `job_importers.source = 'corpus'`. The worker in cloud
 * fills the queue once the nightly ATS sweep has finished. It works on several
 * profiles at once, and they take turns at the parts they share.
 * See sjs-ops planning/CORPUS-MATCHING.md.
 *
 * A night's job carries the skill rarity counts for the profile's phrases:
 * they are counted once a night over one sample of the corpus for every
 * profile together, not once per profile. The two that come between nights
 * count them themselves: a profile's first batch, the moment it has said what
 * it is looking for, and a re-run when what the picks read has changed.
 *
 * A first batch goes before everything else in the queue, since someone is
 * looking at the page it fills, and a night's jobs come last.
 */

import { Queue } from 'bullmq';
import { redisConnection } from './connection.js';

export interface CorpusMatchJobData {
	profileId: number;
	/** The UTC date of the night, `2026-11-13`; part of the job id. */
	night: string;
	/** Postings in the night's rarity sample that name each of this profile's phrases; counted by the processor when absent. */
	df?: Record<string, number>;
	/** Postings in the sample. */
	total?: number;
	/** How many of the day's jobs this profile gets: an account's are shared by its profiles. */
	share?: number;
	/**
	 * Queued by a profile change, not the night: up to 10 picks from the whole
	 * window, which come off the next night's share.
	 */
	rerun?: boolean;
	/** The profile's first batch: up to 50 from the whole window. */
	first?: boolean;
}

/** What a first batch has to choose from, for the page that shows its jobs coming in. */
export interface FirstPicksProgress {
	/** Openings that name one of the profile's titles or skills. */
	openings: number;
	/** The most jobs it will add. */
	of: number;
}

export interface CorpusMatchJobResult {
	/** Picks linked to the profile. */
	linked: number;
	/** It stopped because free accounts have used what we spend on them in a day. */
	outOfRoom?: boolean;
	/** One line for the worker log. */
	detail: string;
}

export const CORPUS_MATCH_QUEUE = 'corpus-match';

/** How long a finished job keeps its id: past the next night, so a restart does not run a night twice. */
const KEEP_SECONDS = 36 * 60 * 60;

const defaultJobOptions = {
	removeOnComplete: { age: KEEP_SECONDS },
	removeOnFail: { age: KEEP_SECONDS },
	attempts: 1
};

/** BullMQ takes the jobs without a priority first, then these, the lowest number first. */
const PRIORITY = { rerun: 1, night: 2 };

let _q: Queue<CorpusMatchJobData, CorpusMatchJobResult> | null = null;

export function getCorpusMatchQueue() {
	if (!_q) {
		_q = new Queue(CORPUS_MATCH_QUEUE, { connection: redisConnection, defaultJobOptions });
		// An EventEmitter with no 'error' listener rethrows what it emits, and the
		// app holds this queue too: a Redis hiccup must not take it down.
		_q.on('error', (err) => console.warn('[corpus-match] queue error:', err.message));
	}
	return _q;
}

/** The job id for a profile's night: one run per profile per night, however often it is asked for. */
export function corpusMatchJobId(profileId: number, night: string) {
	return `corpus-${profileId}-${night}`;
}

/** Whether a profile's night is queued, running or done (within `KEEP_SECONDS`). */
export async function corpusNightQueued(profileId: number, night: string): Promise<boolean> {
	return (await getCorpusMatchQueue().getJob(corpusMatchJobId(profileId, night))) != null;
}

export async function enqueueCorpusMatches(jobs: CorpusMatchJobData[]) {
	if (!jobs.length) return 0;
	await getCorpusMatchQueue().addBulk(
		jobs.map((data) => ({
			name: 'profile',
			data,
			opts: { jobId: corpusMatchJobId(data.profileId, data.night), priority: PRIORITY.night }
		}))
	);
	return jobs.length;
}

/** A profile's re-run, its own job beside the night's. */
export async function enqueueCorpusRerun(profileId: number, night: string) {
	await getCorpusMatchQueue().add(
		'rerun',
		{ profileId, night, rerun: true },
		{ jobId: `corpus-${profileId}-rerun-${Date.now()}`, priority: PRIORITY.rerun }
	);
}

const firstPicksJobId = (profileId: number) => `corpus-${profileId}-first`;

/**
 * A profile's first batch. One at a time, however often it is asked for: the
 * job's id is taken until it is done. Then it is removed, so that the id being
 * gone says it is done, and one that found nothing can be asked for again.
 */
export async function enqueueFirstPicks(profileId: number, now = new Date()) {
	await getCorpusMatchQueue().add(
		'first',
		{ profileId, night: now.toISOString().slice(0, 10), first: true },
		{ jobId: firstPicksJobId(profileId), removeOnComplete: true, removeOnFail: true }
	);
}

/**
 * A profile's first batch while it waits or runs, and null when there is none.
 * Without numbers until its openings have been ranked.
 */
export async function firstPicksProgress(
	profileId: number
): Promise<Partial<FirstPicksProgress> | null> {
	const job = await getCorpusMatchQueue().getJob(firstPicksJobId(profileId));
	if (!job) return null;
	return typeof job.progress === 'object' ? (job.progress as FirstPicksProgress) : {};
}
