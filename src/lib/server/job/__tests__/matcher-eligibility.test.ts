/**
 * Tests for checkEligibility — the in-memory job/preferences eligibility gate.
 *
 * Pure (job + config + profileSkills -> failure reasons | null), but it lives
 * in matcher.ts alongside DB/LLM code, so the db-index and ai-chat imports are
 * stubbed; the taxonomy + skill-match helpers it delegates to stay real.
 *
 * Fixtures use identical strings on both sides for "match" and disjoint
 * canonical values for "mismatch", so assertions don't depend on the exact
 * normalization aliases in job-taxonomy config.
 *
 * Note the `../../../../` in the mock specifiers: vi.mock resolves relative to
 * this file, which sits one directory deeper than the matcher.ts importing
 * those modules. Three levels silently mocks a path that does not exist and
 * leaves the real module in place — harmless for the pure function tested
 * here, which is why it went unnoticed, but not for anything that touches
 * the DB.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({
	dbDirect: { query: {} },
	queryRawDirect: vi.fn(),
	sql: vi.fn(),
	eq: vi.fn(),
	and: vi.fn(),
	desc: vi.fn()
}));
vi.mock('#lib/server/ai-chat/job-utils.ts', () => ({
	createJobMatchingAiChat: vi.fn()
}));

import { checkEligibility, preferenceMisses, type JobMatchConfig } from '../matcher.js';

/** The job checkEligibility takes. makeJob fills in only what it reads. */
type EligibilityJob = Parameters<typeof checkEligibility>[0];

function makeJob(over: Partial<EligibilityJob> = {}): EligibilityJob {
	return {
		job_description: 'A solid job description with details.',
		work_location: null,
		job_types: null,
		skills_required: null,
		skills_preferred: null,
		...over
	} as EligibilityJob;
}

function makeConfig(over: Partial<JobMatchConfig> = {}): JobMatchConfig {
	return {
		id: 1,
		profile_id: 1,
		job_types: null,
		experience_levels: null,
		work_location: null,
		locations: null,
		places: null,
		...over
	};
}

describe('checkEligibility', () => {
	it('returns null when the job passes every active filter', () => {
		const result = checkEligibility(
			makeJob({
				work_location: ['remote'],
				job_types: ['fulltime'],
				skills_required: ['python']
			}),
			makeConfig({ work_location: ['remote'], job_types: ['fulltime'] }),
			['python']
		);
		expect(result).toBeNull();
	});

	it('returns null when the job carries no data for the configured dimensions', () => {
		// No work_location/job_types/skills on the job → those checks are skipped.
		const result = checkEligibility(
			makeJob(),
			makeConfig({ work_location: ['remote'], job_types: ['fulltime'] }),
			['python']
		);
		expect(result).toBeNull();
	});

	it("flags insufficient data when there's no description and no skills", () => {
		const result = checkEligibility(
			makeJob({ job_description: '  ', skills_required: [], skills_preferred: [] }),
			makeConfig(),
			[]
		);
		expect(result).not.toBeNull();
		expect(result!.some((r) => r.includes('Insufficient job data'))).toBe(true);
	});

	// The reported case: preview profile 58, a sustainability applicant whose
	// seven profile skills share no literal string with an Impactpool posting's
	// extracted ones. Every one of her pre-LLM rejections that had no other
	// reason was a job she had imported herself.
	it('does not reject an own-imported job for lack of skill overlap', () => {
		const job = makeJob({
			skills_required: ['ESG Reporting', 'Public Financial Management'],
			// Non-empty on purpose: with no preferred skills the gate stands down for
			// everyone (see skillGateApplies) and this would pass without exercising
			// the own-import exemption at all.
			skills_preferred: ['Donor Reporting'],
			job_description: 'A sustainability role.'
		});
		const config = makeConfig();
		const skills = ['Sustainable Trade', 'Responsible Sourcing'];

		// Not own-imported: the gate fires. That was the "community" pool; it is
		// now only a job queued for a profile that did not import it.
		const notOwn = checkEligibility(job, config, skills, false);
		expect(notOwn).not.toBeNull();
		expect(notOwn!.some((r) => r.includes('No skill overlap'))).toBe(true);

		// Own-imported: the applicant ran the search, so the string compare does
		// not get to veto it.
		expect(checkEligibility(job, config, skills, true)).toBeNull();
	});

	it('still rejects an own-imported job that fails a real preference', () => {
		// The exemption is scoped to the skill check. Location, type and level are
		// things the applicant actually asked for and still apply to their imports.
		const result = checkEligibility(
			makeJob({
				work_location: ['onsite'],
				skills_required: ['ESG Reporting'],
				skills_preferred: ['Donor Reporting']
			}),
			makeConfig({ work_location: ['remote'] }),
			['Sustainable Trade'],
			true
		);
		expect(result).not.toBeNull();
		expect(result!.some((r) => r.includes('Work location mismatch'))).toBe(true);
		expect(result!.some((r) => r.includes('No skill overlap'))).toBe(false);
	});

	// Added by hand: the applicant chose this job knowing it was onsite, so it is
	// scored, and the misses are stored with the score instead (scoreMatch).
	it('lets a hand-added job past every preference', () => {
		const job = makeJob({
			work_location: ['onsite'],
			job_types: ['internship'],
			experience_levels: ['director'],
			skills_required: ['python']
		});
		const config = makeConfig({
			work_location: ['remote'],
			job_types: ['fulltime'],
			experience_levels: ['entry']
		});
		expect(checkEligibility(job, config, ['python'], true, false)).toHaveLength(3);
		expect(checkEligibility(job, config, ['python'], true, true)).toBeNull();
	});

	// What the escape does not cover: a job with nothing in it cannot be scored,
	// whoever added it.
	it('still refuses a hand-added job with nothing to score', () => {
		const result = checkEligibility(
			makeJob({ job_description: '  ' }),
			makeConfig({ work_location: ['remote'] }),
			['python'],
			true,
			true
		);
		expect(result).toEqual([expect.stringContaining('Insufficient job data')]);
	});

	it('defaults to the strict behaviour when the caller does not say', () => {
		const result = checkEligibility(
			makeJob({
				skills_required: ['ESG Reporting'],
				skills_preferred: ['Donor Reporting']
			}),
			makeConfig(),
			['Sustainable Trade']
		);
		expect(result).not.toBeNull();
		expect(result!.some((r) => r.includes('No skill overlap'))).toBe(true);
	});

	// The twin. `buildEligibilityFilter` has always stood the gate down when
	// either list is empty; this function used to run it whenever either was
	// non-empty, so a job with required skills and no preferred ones was scored
	// by the background cycle and written off at 0 by the import queue. Both now
	// read skillGateApplies, and these two cases are the ones that used to differ.
	it('stands the skill gate down when the job lists no preferred skills', () => {
		const result = checkEligibility(
			makeJob({ skills_required: ['rust', 'golang'], skills_preferred: [] }),
			makeConfig(),
			['python', 'typescript']
		);
		expect(result).toBeNull();
	});

	it('stands the skill gate down when the job lists no required skills', () => {
		const result = checkEligibility(
			makeJob({ skills_required: [], skills_preferred: ['rust', 'golang'] }),
			makeConfig(),
			['python', 'typescript']
		);
		expect(result).toBeNull();
	});

	it('flags a work-location mismatch', () => {
		const result = checkEligibility(
			makeJob({ work_location: ['onsite'] }),
			makeConfig({ work_location: ['remote'] }),
			[]
		);
		expect(result!.some((r) => r.includes('Work location mismatch'))).toBe(true);
	});

	it('flags a job-type mismatch', () => {
		const result = checkEligibility(
			makeJob({ job_types: ['internship'] }),
			makeConfig({ job_types: ['fulltime'] }),
			[]
		);
		expect(result!.some((r) => r.includes('Job type mismatch'))).toBe(true);
	});

	it('flags no skill overlap', () => {
		const result = checkEligibility(
			makeJob({ skills_required: ['rust', 'golang'], skills_preferred: ['zig'] }),
			makeConfig(),
			['python', 'typescript']
		);
		expect(result!.some((r) => r.includes('No skill overlap'))).toBe(true);
	});

	it('passes the skill check when at least one skill matches (case-insensitively)', () => {
		const result = checkEligibility(
			makeJob({ skills_required: ['Python'], skills_preferred: ['Rust'] }),
			makeConfig(),
			['python']
		);
		expect(result).toBeNull();
	});

	it('flags an experience-level mismatch', () => {
		const result = checkEligibility(
			makeJob({ experience_levels: ['junior'] }),
			makeConfig({ experience_levels: ['Senior'] }),
			[]
		);
		expect(result!.some((r) => r.includes('Experience level mismatch'))).toBe(true);
	});

	it('passes experience when finer taxonomy levels collapse to the same bucket', () => {
		// principal/staff → lead; junior → entry. Both sides bucket to "lead".
		const result = checkEligibility(
			makeJob({ experience_levels: ['principal'] }),
			makeConfig({ experience_levels: ['Lead'] }),
			[]
		);
		expect(result).toBeNull();
	});

	it('skips the experience check when the job has no level data', () => {
		const result = checkEligibility(
			makeJob({ experience_levels: [] }),
			makeConfig({ experience_levels: ['Senior'] }),
			[]
		);
		expect(result).toBeNull();
	});

	it('accumulates multiple failure reasons', () => {
		const result = checkEligibility(
			makeJob({
				work_location: ['onsite'],
				job_types: ['internship'],
				skills_required: ['rust'],
				// Needed for the skill reason to be one of the three: with no preferred
				// skills the gate stands down and this collects two.
				skills_preferred: ['zig']
			}),
			makeConfig({ work_location: ['remote'], job_types: ['fulltime'] }),
			['python']
		);
		expect(result).not.toBeNull();
		expect(result!.length).toBeGreaterThanOrEqual(3);
	});
});

describe('preferenceMisses', () => {
	it('names each preference the job falls outside of, and nothing else', () => {
		const misses = preferenceMisses(
			makeJob({
				work_location: ['onsite'],
				job_types: ['fulltime'],
				skills_required: ['rust'],
				skills_preferred: ['zig']
			}),
			makeConfig({ work_location: ['remote'], job_types: ['fulltime'] })
		);
		expect(misses).toEqual([expect.stringContaining('Work location mismatch')]);
	});

	it('is empty for a job that fits', () => {
		expect(
			preferenceMisses(
				makeJob({ work_location: ['remote'] }),
				makeConfig({ work_location: ['remote'] })
			)
		).toEqual([]);
	});
});
