/**
 * Tests for demo provisioning — specifically the job-match copy that keeps a
 * clone from re-scoring the whole corpus (the matcher treats a missing
 * job_matches row as work, so a clone without rows costs ~2 LLM calls per
 * corpus job). The SQL is rendered through drizzle's own pg dialect so the
 * assertions pin what would actually be sent, not a hand-built string.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

const {
	mockQueryRawDirect,
	mockBuildProfileExport,
	mockImportExportData,
	mockBuildSettingsExport,
	mockImportSettings,
	mockCopyApplicationsAndPrep,
	mockEntityMap,
	mockFindProfile,
	mockProfileSet
} = vi.hoisted(() => ({
	mockQueryRawDirect: vi.fn(),
	mockBuildProfileExport: vi.fn(),
	mockImportExportData: vi.fn(),
	mockBuildSettingsExport: vi.fn(),
	mockImportSettings: vi.fn(),
	mockCopyApplicationsAndPrep: vi.fn(),
	mockEntityMap: vi.fn(),
	mockFindProfile: vi.fn(),
	mockProfileSet: vi.fn()
}));

vi.mock('#lib/server/db/index.ts', async () => {
	const { sql } = await import('drizzle-orm');
	return {
		dbDirect: {
			query: { profiles: { findFirst: mockFindProfile } },
			update: () => ({
				set: (values: unknown) => {
					mockProfileSet(values);
					return { where: () => Promise.resolve() };
				}
			})
		},
		queryRawDirect: mockQueryRawDirect,
		sql
	};
});
vi.mock('#lib/server/export/entity-map.ts', () => ({ entityMap: mockEntityMap }));
vi.mock('../copy-applications.ts', () => ({
	copyApplicationsAndPrep: mockCopyApplicationsAndPrep
}));

vi.mock('#lib/server/auth/better-auth.ts', () => ({ auth: { api: {} } }));
vi.mock('#lib/tools/get-env.ts', () => ({ getEnv: vi.fn(() => 'test-secret') }));
vi.mock('#lib/server/device-shares.ts', () => ({ insertDeviceShare: vi.fn() }));
vi.mock('#lib/server/export/index.ts', () => ({
	buildProfileExport: mockBuildProfileExport,
	buildSettingsExport: mockBuildSettingsExport,
	importExportData: mockImportExportData,
	importSettings: mockImportSettings
}));

import { cloneProfileInto, copyJobMatches, copyPosts } from '../provision';

function renderSql(query: SQL): { sql: string; params: unknown[] } {
	const rendered = new PgDialect().sqlToQuery(query);
	return { sql: rendered.sql, params: rendered.params };
}

describe('copyJobMatches', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('copies with one INSERT…SELECT re-keyed to the target and returns the row count', async () => {
		mockQueryRawDirect.mockResolvedValueOnce([{ id: 1 }, { id: 2 }, { id: 3 }]);

		const copied = await copyJobMatches(5, 9);

		expect(copied).toBe(3);
		expect(mockQueryRawDirect).toHaveBeenCalledTimes(1);
		const { sql, params } = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		expect(sql).toMatch(/INSERT INTO job_matches/);
		expect(sql).toMatch(/FROM job_matches src/);
		expect(sql).toMatch(/RETURNING id/);
		// Placeholder order. The imports that come over: target (the new
		// row's profile), source (whose imports), source (it has a score). The
		// scores: target (SELECT's profile_id), source (WHERE), source (holds
		// the feed posting), source (the jobs it applied to), target (NOT
		// EXISTS). A swap here would copy the wrong way.
		expect(params).toEqual([9, 5, 5, 9, 5, 5, 5, 9]);
	});

	it('copies only matches on jobs the clone will be able to see', async () => {
		mockQueryRawDirect.mockResolvedValueOnce([]);

		await copyJobMatches(5, 9);

		// A feed's posting the source holds, or a job the source applied to,
		// which the clone holds once the applications are copied. Never a
		// posting only the source's own browser read.
		const { sql } = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		expect(sql).toMatch(
			/ats_postings feed WHERE feed\.job_id = src\.job_id\)\s+AND EXISTS \(\s+SELECT 1 FROM job_importers held\s+WHERE held\.job_id = src\.job_id AND held\.profile_id = \$\d+/
		);
		expect(sql).toMatch(/applications applied\s+WHERE applied\.job_id = src\.job_id/);
	});

	it("gives the clone the source's imports of those feed postings, in the same statement", async () => {
		mockQueryRawDirect.mockResolvedValueOnce([]);

		await copyJobMatches(5, 9);

		// A job is seen by the profile that holds it, so a score alone would be
		// a row about a job the clone cannot open. Only a feed's posting, which
		// the service fetched itself, and only one the source has a score on:
		// an import with no score is work for the matcher, once per demo.
		expect(mockQueryRawDirect).toHaveBeenCalledTimes(1);
		const { sql } = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		expect(sql).toMatch(
			/WITH\s+taken AS \(\s+INSERT INTO job_importers \(date_created, job_id, profile_id, source\)/
		);
		expect(sql).toMatch(/FROM job_importers own\s+WHERE own\.profile_id = \$\d+/);
		expect(sql).toMatch(/ats_postings feed WHERE feed\.job_id = own\.job_id/);
		expect(sql).toMatch(/FROM job_matches scored\s+WHERE scored\.job_id = own\.job_id/);
		expect(sql).toMatch(/ON CONFLICT \(job_id, profile_id\) DO NOTHING/);
	});

	it('returns 0 when the source has no matches (or all pairs already exist)', async () => {
		mockQueryRawDirect.mockResolvedValueOnce([]);

		await expect(copyJobMatches(5, 9)).resolves.toBe(0);
	});

	it('skips pairs the target already has, so overwrite re-clones stay additive', async () => {
		mockQueryRawDirect.mockResolvedValueOnce([]);

		await copyJobMatches(5, 9);

		const { sql } = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		expect(sql).toMatch(/NOT EXISTS \(\s+SELECT 1\s+FROM job_matches dst/);
		expect(sql).toMatch(/dst\.profile_id = \$\d+/);
		expect(sql).toMatch(/dst\.job_id = src\.job_id/);
	});

	it("replaces the target's rows in the same statement when asked to", async () => {
		mockQueryRawDirect.mockResolvedValueOnce([{ id: 1 }]);

		await copyJobMatches(5, 9, { replace: true });

		// One statement: a configured profile whose rows are gone for a moment
		// is work to the matcher.
		expect(mockQueryRawDirect).toHaveBeenCalledTimes(1);
		const { sql, params } = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		expect(sql).toMatch(
			/WITH cleared AS \(DELETE FROM job_matches WHERE profile_id = \$1\),\s+taken AS \(/
		);
		expect(sql).toMatch(/INSERT INTO job_matches/);
		// The rows being deleted are still visible to the SELECT, so the guard
		// would skip every job both profiles hold.
		expect(sql).not.toMatch(/dst\.profile_id/);
		// Target (DELETE), then the imports (target, source, source), then the
		// scores: target (SELECT's profile_id), source (WHERE), source (holds
		// the feed posting), source (the jobs it applied to).
		expect(params).toEqual([9, 9, 5, 5, 9, 5, 5, 5]);
	});

	it('deletes nothing unless asked to', async () => {
		mockQueryRawDirect.mockResolvedValueOnce([]);

		await copyJobMatches(5, 9);

		const { sql } = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		expect(sql).not.toMatch(/DELETE/);
	});

	it('folds duplicate source rows to the freshest per job', async () => {
		mockQueryRawDirect.mockResolvedValueOnce([]);

		await copyJobMatches(5, 9);

		const { sql } = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		expect(sql).toMatch(/SELECT DISTINCT ON \(src\.job_id\)/);
		expect(sql).toMatch(/ORDER BY src\.job_id, src\.date_updated DESC NULLS LAST/);
	});

	it("nulls the source's LLM-log link and any pending re-score request", async () => {
		mockQueryRawDirect.mockResolvedValueOnce([]);

		await copyJobMatches(5, 9);

		const { sql } = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		// ai_chat_scoring slot: between llm_prompt and matched_skills.
		expect(sql).toMatch(/src\.llm_prompt,\s*NULL,\s*src\.matched_skills/);
		// rescore_requested_at slot: right after the factors, before the pay columns.
		expect(sql).toMatch(/src\.score_factors,\s*NULL,\s*src\.pay_ratio/);
	});

	it('keeps the pay ratio, which the asks the clone shares would reproduce', async () => {
		mockQueryRawDirect.mockResolvedValueOnce([]);

		await copyJobMatches(5, 9);

		const { sql } = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		expect(sql).toMatch(
			/rescore_requested_at,\s*pay_ratio,\s*pay_ask,\s*requirement_misses,\s*score_uncapped,\s*preference_fit,\s*preference_parts,\s*avoid_work\s*\)/
		);
		expect(sql).toMatch(
			/src\.pay_ratio,\s*src\.pay_ask,\s*src\.requirement_misses,\s*src\.score_uncapped,\s*src\.preference_fit,\s*src\.preference_parts,\s*src\.avoid_work\s*FROM job_matches src/
		);
	});

	it("keeps Jev's factors, which a match's text is written from", async () => {
		mockQueryRawDirect.mockResolvedValueOnce([]);

		await copyJobMatches(5, 9);

		const { sql } = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		expect(sql).toMatch(/match_summary,\s*score_factors,\s*rescore_requested_at/);
		expect(sql).toMatch(/src\.match_summary,\s*src\.score_factors,/);
	});
});

describe('cloneProfileInto', () => {
	const sourceChanged = new Date('2026-03-01T10:00:00Z');
	const mapEntity = () => null;

	beforeEach(() => {
		vi.clearAllMocks();
		mockBuildProfileExport.mockResolvedValue({
			data: { profile: {} },
			entityPositions: 'positions'
		});
		mockImportExportData.mockResolvedValue({ profileId: 42, createdIds: 'created' });
		mockBuildSettingsExport.mockResolvedValue({ tasks: [] });
		mockImportSettings.mockResolvedValue(undefined);
		mockQueryRawDirect.mockResolvedValue([]);
		mockEntityMap.mockReturnValue(mapEntity);
		mockCopyApplicationsAndPrep.mockResolvedValue({
			applications: 2,
			stories: 1,
			cheatSheets: 1,
			versions: 1,
			droppedDecisions: 0
		});
		mockFindProfile.mockResolvedValue({ date_updated: sourceChanged });
		vi.spyOn(console, 'log').mockImplementation(() => {});
	});

	it('copies the applications and the interview preparation, mapped by what the import created', async () => {
		await cloneProfileInto(7, 'user-1');

		// The map is built from the two halves of this round trip and no other.
		expect(mockEntityMap).toHaveBeenCalledWith('positions', 'created');
		expect(mockCopyApplicationsAndPrep).toHaveBeenCalledWith(7, 42, mapEntity);
		// After the profile exists, and after its job matches: an application's
		// posting then has its score beside it.
		expect(mockCopyApplicationsAndPrep.mock.invocationCallOrder[0]).toBeGreaterThan(
			mockQueryRawDirect.mock.invocationCallOrder[0]
		);
	});

	it('leaves the copy changed when its source last changed, not today', async () => {
		await cloneProfileInto(7, 'user-1');

		// A version made for a job says "your profile changed since this was
		// built" when the profile's date is the later one. Every write of the
		// clone stamps today, so the source's date goes on last.
		expect(mockProfileSet).toHaveBeenCalledWith({ date_updated: sourceChanged });
		expect(mockProfileSet.mock.invocationCallOrder[0]).toBeGreaterThan(
			mockImportSettings.mock.invocationCallOrder[0]
		);
	});

	it('takes the tasks on the source’s own custom sites along', async () => {
		await cloneProfileInto(7, 'user-1');
		expect(mockImportSettings.mock.calls[0][3]).toMatchObject({ anySite: true });
	});

	it('replaces the matches of a profile it writes over, and only of that one', async () => {
		// A template set again from another profile kept the first one's scores
		// and explanations, and every demo got them beside the new name.
		await cloneProfileInto(7, 'user-1', { overwriteProfileId: 42 });
		await cloneProfileInto(7, 'user-1');

		const over = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		expect(over.sql).toMatch(/DELETE FROM job_matches WHERE profile_id = \$1/);
		expect(over.params).toEqual([42, 42, 7, 7, 42, 7, 7, 7]);
		const fresh = renderSql(mockQueryRawDirect.mock.calls[1][0]);
		expect(fresh.sql).not.toMatch(/DELETE/);
	});

	it('copies the source matches to the imported profile before settings apply the match config', async () => {
		mockQueryRawDirect.mockResolvedValueOnce([{ id: 1 }]);
		mockQueryRawDirect.mockResolvedValueOnce([{ id: 5 }]);

		const profileId = await cloneProfileInto(7, 'user-1');

		expect(profileId).toBe(42);
		const { params } = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		expect(params).toEqual([42, 7, 7, 42, 7, 7, 7, 42]);
		// The matcher treats a configured profile with missing rows as work, so
		// the copy must land between the profile import and the settings import.
		expect(mockQueryRawDirect.mock.invocationCallOrder[0]).toBeGreaterThan(
			mockImportExportData.mock.invocationCallOrder[0]
		);
		expect(mockQueryRawDirect.mock.invocationCallOrder[0]).toBeLessThan(
			mockImportSettings.mock.invocationCallOrder[0]
		);
		// The profile export carries no posts; the clone copies them itself.
		expect(renderSql(mockQueryRawDirect.mock.calls[1][0]).sql).toContain('INSERT INTO posts');
	});
});

describe('copyPosts', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('copies the source posts to the target with one INSERT…SELECT and returns the count', async () => {
		mockQueryRawDirect.mockResolvedValueOnce([{ id: 1 }, { id: 2 }]);
		expect(await copyPosts(7, 42)).toBe(2);
		const { sql, params } = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		expect(sql).toMatch(/INSERT INTO posts/);
		expect(sql).toMatch(/FROM posts src/);
		expect(params).toEqual([42, 7]);
	});

	it('leaves taken-down posts behind and never copies a post as indexable', async () => {
		mockQueryRawDirect.mockResolvedValueOnce([]);
		await copyPosts(7, 42);
		const { sql } = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		expect(sql).toMatch(/src\.takedown_reason IS NULL/);
		expect(sql).toMatch(/src\.canonical_url, false, src\.featured/);
	});

	it('drops the cover and the subject links, which are ids in the source profile', async () => {
		mockQueryRawDirect.mockResolvedValueOnce([]);
		await copyPosts(7, 42);
		const { sql } = renderSql(mockQueryRawDirect.mock.calls[0][0]);
		for (const col of ['cover_id', 'work_experience_id', 'side_project_id', 'story_id']) {
			expect(sql).not.toContain(col);
		}
	});

	it('skips a slug the target already has, so an overwrite re-clone stays additive', async () => {
		mockQueryRawDirect.mockResolvedValueOnce([]);
		await copyPosts(7, 42);
		expect(renderSql(mockQueryRawDirect.mock.calls[0][0]).sql).toMatch(
			/ON CONFLICT \(profile_id, slug\) DO NOTHING/
		);
	});
});
