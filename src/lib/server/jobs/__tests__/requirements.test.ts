import { describe, expect, it, vi } from 'vitest';

// The module reads the database and calls a model on demand; these tests
// cover only its pure half, so neither is reached.
vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));
vi.mock('#lib/server/ai-chat/job-utils.ts', () => ({ runProfileAiChat: vi.fn() }));

const { cleanRequirements, quoteInPosting, requirementsInput } = await import('../requirements');

const posting = requirementsInput({
	title: 'Full-Stack Engineer (Python)',
	job_description:
		'What you bring:\n- A university degree in computer science, software engineering, or a related background;\n- Fluent in Dutch and English\n- Rijbewijs B is een pré',
	skills_required: ['Python', 'Bachelor’s degree'],
	skills_preferred: null
});

describe('quoteInPosting', () => {
	it('finds a quote up to case, spacing and punctuation', () => {
		expect(
			quoteInPosting('a University degree in computer science, software engineering', posting)
		).toBe(true);
		expect(quoteInPosting('Fluent in  Dutch and English', posting)).toBe(true);
		expect(quoteInPosting("Bachelor's degree", posting)).toBe(true);
	});

	it('refuses a quote the posting does not hold', () => {
		expect(quoteInPosting("Master's degree in physics", posting)).toBe(false);
		expect(quoteInPosting('', posting)).toBe(false);
	});
});

describe('cleanRequirements', () => {
	it('keeps grounded entries and fixes their shape', () => {
		const kept = cleanRequirements(
			{
				requirements: [
					{
						kind: 'education',
						text: 'A university degree in computer science, software engineering, or a related background',
						required: true,
						allows_equivalent: false,
						level: 6,
						field: 'computer science'
					},
					{
						kind: 'language',
						text: 'Fluent in Dutch and English',
						required: true,
						level: 5,
						language: 'nl'
					},
					{
						kind: 'language',
						text: 'Fluent in Dutch and English',
						required: true,
						level: 5,
						language: 'English'
					},
					{ kind: 'License', text: 'Rijbewijs B is een pré', required: false, field: 'B' }
				]
			},
			posting
		);
		expect(kept.map((r) => [r.kind, r.language, r.level, r.required])).toEqual([
			['education', null, 6, true],
			['language', 'nl', 5, true],
			['language', 'en', 5, true],
			['licence', null, null, false]
		]);
	});

	it('drops what it cannot use: an invented quote, an unknown kind, a language with no code, a duplicate', () => {
		const kept = cleanRequirements(
			{
				requirements: [
					{ kind: 'education', text: "Master's degree in physics", required: true, level: 7 },
					{ kind: 'skill', text: 'Python', required: true },
					{ kind: 'language', text: 'Fluent in Dutch and English', required: true, language: 'xx' },
					{ kind: 'education', text: 'Bachelor’s degree', required: true, level: 6 },
					{ kind: 'education', text: "Bachelor's degree", required: true, level: 6 }
				]
			},
			posting
		);
		expect(kept).toHaveLength(1);
	});

	it('nulls a level out of range, and reads a missing list as none', () => {
		const [edu] = cleanRequirements(
			{ requirements: [{ kind: 'education', text: 'Bachelor’s degree', level: 12 }] },
			posting
		);
		expect(edu.level).toBeNull();
		expect(cleanRequirements({}, posting)).toEqual([]);
		expect(cleanRequirements(null, posting)).toEqual([]);
	});
});

describe('cleanRequirements: what the code settles itself', () => {
	const text = (t: string) =>
		requirementsInput({
			title: null,
			job_description: t,
			skills_required: null,
			skills_preferred: null
		});

	it('reads "werk- en denkniveau" as accepting an equivalent, whatever the model says', () => {
		const posting = text(
			'- Minimaal HBO werk- en denkniveau\n- WO werk- en denkniveau, aantoonbaar door een afgeronde WO-master'
		);
		const [level, diploma] = cleanRequirements(
			{
				requirements: [
					{
						kind: 'education',
						text: 'Minimaal HBO werk- en denkniveau',
						required: true,
						allows_equivalent: false,
						level: 6
					},
					{
						kind: 'education',
						text: 'WO werk- en denkniveau, aantoonbaar door een afgeronde WO-master',
						required: true,
						allows_equivalent: false,
						level: 7
					}
				]
			},
			posting
		);
		expect(level.allows_equivalent).toBe(true);
		expect(diploma.allows_equivalent).toBe(false);
	});

	it('drops the other kind', () => {
		const posting = text('Meertalig');
		expect(
			cleanRequirements(
				{ requirements: [{ kind: 'other', text: 'Meertalig', required: true }] },
				posting
			)
		).toEqual([]);
	});
});
