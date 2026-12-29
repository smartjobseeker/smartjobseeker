import { describe, expect, it } from 'vitest';
import { lacksPosting, linkSite, scoredMatch, skillGlance } from './job-glance.ts';

describe('scoredMatch', () => {
	it('keeps a scored match', () => {
		const match = { score: 82, skip_reason: null };
		expect(scoredMatch(match)).toBe(match);
	});

	it('drops one that was filtered out before scoring, and a missing one', () => {
		expect(scoredMatch({ score: 0, skip_reason: 'filtered_out' })).toBeNull();
		expect(scoredMatch(undefined)).toBeNull();
	});
});

describe('skillGlance', () => {
	it('puts the matched skills first and counts them', () => {
		const glance = skillGlance(['Go', 'Python', 'Helm', 'SQL'], ['SQL', 'Python', 'CSS']);
		expect(glance.shown.map((s) => s.name)).toEqual(['Python', 'SQL', 'Go', 'Helm']);
		expect(glance).toMatchObject({ matched: 2, total: 4, more: 0 });
	});

	it('counts the ones past the limit, matched or not', () => {
		const glance = skillGlance(['Go', 'Python', 'Helm'], ['Go', 'Python', 'Helm'], 2);
		expect(glance.shown).toHaveLength(2);
		expect(glance).toMatchObject({ matched: 3, total: 3, more: 1 });
	});

	it('names a skill the posting lists twice once', () => {
		expect(skillGlance(['Go', 'Go'], []).total).toBe(1);
	});

	it('reads a job without skills as none', () => {
		expect(skillGlance(null, null)).toEqual({ shown: [], more: 0, matched: 0, total: 0 });
	});
});

describe('lacksPosting', () => {
	it('is true for a job saved as a title and a link', () => {
		expect(lacksPosting({ job_description: null, skills_required: null })).toBe(true);
		expect(lacksPosting({ job_description: '  ', skills_required: [] })).toBe(true);
	});

	it('is false once there is a text or a list of skills', () => {
		expect(lacksPosting({ job_description: 'We build', skills_required: null })).toBe(false);
		expect(lacksPosting({ job_description: null, skills_required: ['Go'] })).toBe(false);
	});
});

describe('linkSite', () => {
	it('is the host without www', () => {
		expect(linkSite('https://www.example.com/careers/?id=1')).toBe('example.com');
	});

	it('leaves what is not a link as it is', () => {
		expect(linkSite('example')).toBe('example');
	});
});
