import { describe, expect, it } from 'vitest';
import { lacksPosting, linkSite, roleExcerpt, skillGlance } from './job-glance.ts';

const ROLE =
	'As a lead engineer you build the tools our support teams work in every day, from idea to release.';
const EMPLOYER =
	'Acme Corp makes accounting software for small hotels and restaurants, in more than 20 countries.';

describe('skillGlance', () => {
	it('keeps the order of the posting and counts the ones past the limit', () => {
		expect(skillGlance(['Go', 'Python', 'Go', 'Helm'], null, 2)).toEqual({
			shown: [
				{ name: 'Go', matched: false },
				{ name: 'Python', matched: false }
			],
			more: 1
		});
	});

	it('puts the skills you have first, so the limit does not hide them', () => {
		expect(skillGlance(['Go', 'Python', 'Helm', 'SQL'], ['SQL', 'Python', 'CSS'], 3)).toEqual({
			shown: [
				{ name: 'Python', matched: true },
				{ name: 'SQL', matched: true },
				{ name: 'Go', matched: false }
			],
			more: 1
		});
	});

	it('reads a job without skills as none', () => {
		expect(skillGlance(null)).toEqual({ shown: [], more: 0 });
	});
});

describe('roleExcerpt', () => {
	it('starts at the first full sentences, past headings, labels and lists', () => {
		const posting = `# Lead Engineer\nLocation: Remote\n- ${EMPLOYER}\n\n**Your role**\n${ROLE}`;
		expect(roleExcerpt(posting)).toBe(ROLE);
	});

	it('passes over what is said about the employer', () => {
		expect(roleExcerpt(`About us\n${EMPLOYER}\nThe role\n${ROLE}`)).toBe(ROLE);
		expect(roleExcerpt(`${EMPLOYER}\n${ROLE}`, EMPLOYER)).toBe(ROLE);
	});

	it('falls back to the employer only when the card does not show it already', () => {
		expect(roleExcerpt(`About us\n${EMPLOYER}`)).toBe(EMPLOYER);
		expect(roleExcerpt(`About us\n${EMPLOYER}`, EMPLOYER)).toBeNull();
	});

	it('skips half a sentence', () => {
		expect(roleExcerpt(`and ${ROLE}\n${ROLE}`)).toBe(ROLE);
	});

	it('stops after about a paragraph', () => {
		expect(roleExcerpt(Array(10).fill(ROLE).join('\n'))!.length).toBeLessThan(330);
	});

	it('is null for a posting without prose, or without text', () => {
		expect(roleExcerpt('Senior Engineer\n- Go\n- Python')).toBeNull();
		expect(roleExcerpt(null)).toBeNull();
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
