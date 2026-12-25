import { beforeEach, describe, expect, it, vi } from 'vitest';
import { markCoverage, postingLines } from '../tailor-version';
import {
	assumedLevels,
	expandUpwardBySeed,
	resolveConcepts
} from '#lib/server/job/skill-ontology.ts';
import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
import type { Candidate } from '#lib/tailoring.ts';

// The module reaches for the database, the model and the embedding provider at
// import time; none of that is what these tests are about.
vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: { query: {} } }));
vi.mock('#lib/server/ai-chat/utils.ts', () => ({ createAndGenerateAiChat: vi.fn() }));
vi.mock('#lib/server/documents/content-embeddings.ts', () => ({
	semanticScoreUnits: vi.fn(),
	poolKey: (t: string, id: number) => `${t}:${id}`
}));
vi.mock('#lib/server/documents/content-retrieval.ts', () => ({
	scoreUnitAgainstQuery: vi.fn(() => 0)
}));
vi.mock('#lib/server/job/skill-ontology.ts', () => ({
	assumedLevels: vi.fn(async () => new Map()),
	expandUpwardBySeed: vi.fn(async () => new Map()),
	resolveConcepts: vi.fn(async () => new Map())
}));

describe('postingLines', () => {
	it('reads a posting a line at a time, without headings or list markers', () => {
		expect(
			postingLines({
				title: 'Full Stack Automation Engineer',
				job_description:
					'Wie ben jij?\n* Je bouwt de hele keten. Van database tot scherm.\n\n' +
					'- Ervaring met het coachen van ontwikkelteams is een pré.\n' +
					'* Je bouwt de hele keten. Van database tot scherm.',
				responsibilities: ['Automate the delivery pipeline in Azure DevOps']
			})
		).toEqual([
			'Full Stack Automation Engineer',
			'Je bouwt de hele keten. Van database tot scherm.',
			'Ervaring met het coachen van ontwikkelteams is een pré.',
			'Automate the delivery pipeline in Azure DevOps'
		]);
	});
});

describe('markCoverage: what the applicant holds, and where it is written down', () => {
	// A requirement is answered by the words an item says, and the graph is what
	// knows PostgreSQL answers SQL. What it can answer for is whatever it was
	// seeded with — and the seed used to be the skills block alone, so a profile
	// that records a technology against the role where it was used held it as far
	// as this pass was concerned nowhere at all.
	const profile = {
		tech_skill_categories: [{ tech_skills: [{ name: 'Python' }] }],
		work_experiences: [
			{
				work_experience_technologies: [{ name: 'PostgreSQL' }],
				work_experience_projects: [
					{ work_experience_project_technologies: [{ name: 'Kubernetes' }] }
				]
			}
		],
		side_projects: [{ side_project_technologies: [{ name: 'Svelte' }] }]
	};

	const bulletSaying = (text: string): Candidate => ({
		entityType: OVERRIDE_ENTITIES.achievement,
		entityId: 1,
		parentId: 1,
		label: text,
		chars: text.length,
		visible: true,
		pinned: false,
		score: 0
	});

	beforeEach(() => {
		vi.mocked(expandUpwardBySeed).mockReset();
		vi.mocked(expandUpwardBySeed).mockResolvedValue(new Map());
		vi.mocked(resolveConcepts).mockReset();
		vi.mocked(resolveConcepts).mockResolvedValue(new Map());
		vi.mocked(assumedLevels).mockReset();
		vi.mocked(assumedLevels).mockResolvedValue(new Map());
	});

	// One application: the walk from RAG reaches LLM, and the job spells LLM
	// "Large Language Models", an approved alias of it.
	const ragProfile = { tech_skill_categories: [{ tech_skills: [{ name: 'RAG' }] }] };
	const llm = { id: 7, slug: 'llm', label: 'LLM' };
	const ragReachesLlm = () =>
		vi
			.mocked(expandUpwardBySeed)
			.mockResolvedValue(new Map([['rag', [{ slug: 'rag' }, { slug: 'llm' }]]]) as never);

	it('answers a requirement the job spells as an alias of what the walk reached', async () => {
		ragReachesLlm();
		vi.mocked(resolveConcepts).mockResolvedValue(new Map([['largelanguagemodels', llm]]));
		const bullet = bulletSaying('Built a RAG pipeline over the support docs');
		await markCoverage([bullet], ragProfile, ['Large Language Models']);
		expect(bullet.covers).toEqual(['Large Language Models']);
	});

	it("counts the concept's own name as naming the requirement", async () => {
		vi.mocked(resolveConcepts).mockResolvedValue(
			new Map([['informationsecurity', { id: 9, slug: 'security', label: 'Security' }]])
		);
		const bullet = bulletSaying('Automated supply-chain security with Dependabot');
		await markCoverage([bullet], profile, ['Information Security']);
		expect(bullet.covers).toEqual(['Information Security']);
	});

	it('answers each name a job lists one skill under', async () => {
		ragReachesLlm();
		vi.mocked(resolveConcepts).mockResolvedValue(
			new Map([
				['llm', llm],
				['largelanguagemodels', llm]
			])
		);
		const bullet = bulletSaying('Built a RAG pipeline over the support docs');
		await markCoverage([bullet], ragProfile, ['LLM'], ['Large Language Models']);
		expect(bullet.covers).toEqual(['LLM', 'Large Language Models']);
	});

	it('records the word a line names a requirement by, for the review to judge', async () => {
		vi.mocked(expandUpwardBySeed).mockResolvedValue(
			new Map([['github', [{ slug: 'git' }, { slug: 'versioncontrol' }]]]) as never
		);
		const bullet = bulletSaying('StateKit, open-sourced on GitHub with over 150 stars');
		const holdsGitHub = { tech_skill_categories: [{ tech_skills: [{ name: 'GitHub' }] }] };
		await markCoverage([bullet], holdsGitHub, ['Version Control']);
		expect(bullet.coveredAs).toEqual({ 'Version Control': 'GitHub' });
	});

	it('records the skill’s own spelling when the line has it', async () => {
		vi.mocked(expandUpwardBySeed).mockResolvedValue(
			new Map([['postgresql', [{ slug: 'sql' }]]]) as never
		);
		const bullet = bulletSaying('Tuned the SQL behind the PostgreSQL reports');
		await markCoverage([bullet], profile, ['SQL']);
		expect(bullet.coveredAs).toEqual({ SQL: 'SQL' });
	});

	describe('a skill taken for granted', () => {
		// One application: a senior developer's resume held StateKit for "Version
		// Control" because its summary says "open-sourced on GitHub".
		const developer = (start: string) => ({
			tech_skill_categories: [
				{
					tech_skills: [
						{ name: 'GitHub' },
						{ name: 'Python' },
						{ name: 'Django' },
						{ name: 'React' }
					]
				}
			],
			work_experiences: [{ start_date: start, end_date: null }]
		});
		const litState = () => bulletSaying('StateKit, open-sourced on GitHub with over 150 stars');
		const takenFrom = (from: string, line: string) =>
			vi
				.mocked(assumedLevels)
				.mockResolvedValue(new Map([['versioncontrol', { from, for: line }]]));

		beforeEach(() => {
			vi.mocked(resolveConcepts).mockResolvedValue(
				new Map([['versioncontrol', { id: 3, slug: 'versioncontrol', label: 'Version control' }]])
			);
			vi.mocked(expandUpwardBySeed).mockResolvedValue(
				new Map([
					['github', [{ slug: 'versioncontrol' }, { slug: 'softwaredevelopment' }]],
					['python', [{ slug: 'softwaredevelopment' }]],
					['django', [{ slug: 'softwaredevelopment' }]],
					['react', [{ slug: 'softwaredevelopment' }]]
				]) as never
			);
		});

		it('holds no line for it', async () => {
			takenFrom('junior', 'software developers');
			const bullet = litState();
			const assumed = await markCoverage([bullet], developer('2010-01-01'), ['Version Control']);
			expect(assumed).toEqual(['Version Control']);
			expect(bullet.covers).toBeUndefined();
		});

		it('holds one below the level it is taken for granted from', async () => {
			takenFrom('senior', 'software developers');
			const bullet = litState();
			const lastYear = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
			expect(await markCoverage([bullet], developer(lastYear), ['Version Control'])).toEqual([]);
			expect(bullet.covers).toEqual(['Version Control']);
		});

		it('holds one outside the line of work it is taken for granted in', async () => {
			takenFrom('junior', 'marketers');
			const bullet = litState();
			expect(await markCoverage([bullet], developer('2010-01-01'), ['Version Control'])).toEqual(
				[]
			);
			expect(bullet.covers).toEqual(['Version Control']);
		});
	});

	it('seeds the graph with every place a skill name is written down', async () => {
		await markCoverage([bulletSaying('did things')], profile, ['SQL']);
		expect(vi.mocked(expandUpwardBySeed).mock.calls[0][0].sort()).toEqual([
			'Kubernetes',
			'PostgreSQL',
			'Python',
			'Svelte'
		]);
	});

	it('credits a bullet naming a technology the profile only lists at a role', async () => {
		// Upward only: PostgreSQL reaches SQL, and a SQL requirement is answered.
		vi.mocked(expandUpwardBySeed).mockResolvedValue(
			new Map([['postgresql', [{ slug: 'sql' }]]]) as never
		);
		const bullet = bulletSaying('Cut checkout latency by tuning PostgreSQL');
		await markCoverage([bullet], profile, ['SQL']);
		expect(bullet.covers).toEqual(['SQL']);
	});

	it('counts what the job lists as a plus, in any form of the word', async () => {
		// One application lists Mentoring as a plus; the only line about it says
		// "Mentored", and the trim cut it.
		const bullet = bulletSaying('Mentored junior & medior devs through code review');
		await markCoverage([bullet], profile, ['Python'], ['Mentoring']);
		expect(bullet.covers).toEqual(['Mentoring']);
	});

	it('files a skill on both lists under the required spelling', async () => {
		const bullet = bulletSaying('Tuned the SQL queries');
		await markCoverage([bullet], profile, ['SQL'], ['sql']);
		expect(bullet.covers).toEqual(['SQL']);
	});

	it('still reads a requirement spelled out, when the graph cannot be reached', async () => {
		vi.mocked(expandUpwardBySeed).mockRejectedValue(new Error('graph down'));
		const bullet = bulletSaying('Ran the Python side of the pipeline');
		await markCoverage([bullet], profile, ['Python']);
		expect(bullet.covers).toEqual(['Python']);
	});
});
