import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ run: vi.fn(), directives: vi.fn() }));
vi.mock('#lib/server/db/index.ts', () => ({ dbDirect: {} }));
vi.mock('#lib/server/ai-chat/job-utils.ts', () => ({ runProfileAiChat: h.run }));
vi.mock('#lib/server/ai-chat/directives.ts', () => ({ directivesText: h.directives }));
vi.mock('#lib/server/documents/room.ts', () => ({ withDocumentRoom: vi.fn() }));
vi.mock('#lib/server/documents/store.ts', () => ({
	saveExtractedProject: vi.fn(),
	setProjectSummary: vi.fn()
}));
vi.mock('#lib/server/documents/summarize.ts', () => ({ summarizeProject: vi.fn() }));

import {
	askInterviewQuestions,
	cleanAnswers,
	cleanDraft,
	cleanQuestions,
	interviewNote,
	MAX_ANSWERS_CHARS,
	MAX_QUESTIONS,
	renderInterviewContext,
	writeFromInterview,
	type InterviewContext
} from './project-interview';

const ctx: InterviewContext = {
	profileId: 7,
	projectId: 3,
	workExperienceId: 2,
	project: {
		name: 'Northwind',
		project_role: '',
		start_date: '',
		end_date: '',
		description: '',
		outcome: '',
		technologies: ['PHP']
	},
	role: {
		name: 'Acme Agency',
		position: 'Web Developer',
		location: 'Austin, US',
		start_date: '2011-08-01',
		end_date: '2013-02-01',
		description: 'Web agency',
		summary: 'Built client sites.',
		achievements: ['Built shops for Northwind and Globex.'],
		technologies: ['PHP', 'jQuery']
	},
	otherProjects: [{ name: 'Ran the Scrum team', description: 'Two-week sprints.', outcome: '' }],
	sources: []
};

const ok = (response: unknown) => h.run.mockResolvedValue({ success: true, response });

describe('renderInterviewContext', () => {
	it('names the role, its achievements and the other projects', () => {
		const text = renderInterviewContext(ctx);
		expect(text).toContain('Web Developer at Acme Agency, Austin, US, 2011-08-01 to 2013-02-01');
		expect(text).toContain('- Built shops for Northwind and Globex.');
		expect(text).toContain('### Ran the Scrum team');
		expect(text).toContain('Technologies: PHP');
	});

	it('says what is missing rather than leaving blanks', () => {
		const text = renderInterviewContext(ctx);
		expect(text).toContain('Description: (none yet)');
		expect(text).toContain('Dates: (not set)');
		expect(text).toMatch(/attached to this project\n\(none\)/);
	});
});

describe('cleanAnswers', () => {
	it('drops skipped questions and anything that is not a question and an answer', () => {
		expect(
			cleanAnswers([
				{ question: ' What was it? ', answer: ' A shop. ' },
				{ question: 'Your part?', answer: '   ' },
				{ question: '', answer: 'orphan' },
				'junk'
			])
		).toEqual([{ question: 'What was it?', answer: 'A shop.' }]);
		expect(cleanAnswers('nope')).toEqual([]);
	});

	it('stops at the cap rather than sending an essay', () => {
		const long = 'x'.repeat(MAX_ANSWERS_CHARS / 2);
		expect(cleanAnswers([1, 2, 3].map((n) => ({ question: `Q${n}`, answer: long })))).toHaveLength(
			1
		);
	});
});

describe('cleanQuestions', () => {
	it('lifts bare strings, drops repeats and ones already asked, and caps the count', () => {
		const raw = [
			'What was it?',
			{ question: 'what was it?', why: 'dup' },
			{ question: 'Your part?', why: 'your part' },
			{ question: 'Already asked', why: '' },
			...Array.from({ length: 10 }, (_, i) => ({ question: `Q${i}`, why: '' }))
		];
		const out = cleanQuestions(raw, 4, ['Already asked']);
		expect(out).toEqual([
			{ question: 'What was it?', why: '' },
			{ question: 'Your part?', why: 'your part' },
			{ question: 'Q0', why: '' },
			{ question: 'Q1', why: '' }
		]);
	});
});

describe('askInterviewQuestions', () => {
	it('sends the context and the answers so far, and leaves out what was asked', async () => {
		ok({
			questions: [
				{ question: 'What was it?', why: 'what it was' },
				{ question: 'Who used it?', why: 'users' }
			]
		});
		const out = await askInterviewQuestions(ctx, [{ question: 'What was it?', answer: 'A shop' }]);
		const [profileId, key, vars] = h.run.mock.calls.at(-1)!;
		expect(profileId).toBe(7);
		expect(key).toBe('ask_project_interview_questions');
		expect(vars.answers).toBe('Q: What was it?\nA: A shop');
		expect(vars.maxQuestions).toBe(String(MAX_QUESTIONS));
		expect(out).toEqual([{ question: 'Who used it?', why: 'users' }]);
	});

	it('returns null when the model fails', async () => {
		h.run.mockResolvedValue({ success: false, response: null });
		expect(await askInterviewQuestions(ctx, [])).toBeNull();
	});
});

describe('cleanDraft', () => {
	it('keeps first person, drops listed technologies and caps the short fields', () => {
		const draft = cleanDraft(
			{
				name: 'N'.repeat(300),
				project_role: 'Lead',
				description: 'The applicant built the shop.',
				outcome: '',
				technologies: ['php', 'MySQL', 'MySQL'],
				outcomeFrom: '',
				followUps: [{ question: 'How did it end?', why: 'the outcome' }]
			},
			ctx,
			[]
		);
		expect(draft?.name).toHaveLength(255);
		expect(draft?.description).toBe('I built the shop.');
		expect(draft?.technologies).toEqual(['MySQL']);
		expect(draft?.followUps).toEqual([{ question: 'How did it end?', why: 'the outcome' }]);
	});

	it('is null when there is nothing to apply', () => {
		expect(cleanDraft({ name: 'Built a shop', description: '', outcome: '' }, ctx, [])).toBeNull();
	});
});

describe('writeFromInterview', () => {
	it('does not call the model without an answer', async () => {
		h.run.mockClear();
		expect(await writeFromInterview(ctx, [{ question: 'What was it?', answer: ' ' }])).toBeNull();
		expect(h.run).not.toHaveBeenCalled();
	});

	it('passes the directives for written answers, or says there are none', async () => {
		h.directives.mockResolvedValue('');
		ok({ description: 'I built it.', outcome: '' });
		await writeFromInterview(ctx, [{ question: 'What was it?', answer: 'A shop' }]);
		expect(h.directives).toHaveBeenCalledWith(7, 'answers');
		const [, key, vars] = h.run.mock.calls.at(-1)!;
		expect(key).toBe('write_project_from_interview');
		expect(vars.standingDirectives).toBe('(none recorded)');
	});
});

describe('interviewNote', () => {
	it('titles the note by project and day, and keeps only the answered questions', () => {
		const note = interviewNote(
			'Northwind',
			[
				{ question: 'What was it?', answer: 'A shop' },
				{ question: 'Skipped', answer: '' }
			],
			new Date('2026-12-14T10:00:00Z')
		);
		expect(note.title).toBe('Interview: Northwind, 2026-12-14');
		expect(note.text).toContain('**What was it?**\n\nA shop');
		expect(note.text).not.toContain('Skipped');
	});
});
