/**
 * The message behind a first draft is edited and sent again, and this time the AI
 * answers with advice. The draft's version is gone, so its text has to go as well:
 * left on the row it is a text no version holds, which the timeline cannot show and
 * the next save takes for the applicant's own.
 *
 * And the first review of a letter or an answer: of the newest version, not the text.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const DRAFT = 'The removed draft.';

const { row, written } = vi.hoisted(() => ({
	row: { value: {} as Record<string, unknown> },
	written: [] as Record<string, unknown>[]
}));
vi.mock('#lib/server/db/index.ts', () => {
	const query = { findFirst: vi.fn(async () => row.value), findMany: vi.fn(async () => []) };
	const db = {
		query: {
			application_letters: query,
			application_questions: query,
			project_stories: query,
			cheat_sheets: query,
			posts: query
		},
		update: () => ({
			set: (values: Record<string, unknown>) => {
				written.push(values);
				return { where: async () => undefined };
			}
		})
	};
	return { db, dbDirect: db };
});

const engine = vi.hoisted(() => ({
	ensureBaselineVersion: vi.fn(),
	latestContent: vi.fn(),
	newestToRevise: vi.fn(),
	recordVersion: vi.fn(),
	syncLiveText: vi.fn()
}));
vi.mock('../entity-versions', async (original) => ({
	...(await original<typeof import('../entity-versions')>()),
	...engine
}));

const ask = vi.hoisted(() => vi.fn());
vi.mock('../utils', async (original) => ({
	...(await original<typeof import('../utils')>()),
	createAndGenerateAiChat: ask
}));
vi.mock('#lib/server/posts/subject.ts', () => ({
	readPostSubject: async () => ({ label: null, material: '' })
}));

import { generateApplicationLetter } from '../application-letter';
import { generateApplicationQuestionAnswer } from '../application-question';
import { generateProfileCheatSheet } from '../profile-cheatsheet';
import { generateProfilePost } from '../profile-post';
import { generateProfileStory } from '../profile-story';

beforeEach(() => {
	vi.clearAllMocks();
	written.length = 0;
	row.value = {
		id: 3,
		profile_id: 1,
		title: 'A move to Postgres',
		question: 'Why this job?',
		letter_type: 'cover_letter',
		situation: DRAFT,
		content: DRAFT,
		answer: DRAFT,
		application: { id: 16, profile_id: 1, job: { id: 5, title: 'Developer', company: 'Acme' } }
	};
	engine.latestContent.mockResolvedValue(null);
	engine.newestToRevise.mockResolvedValue(null);
	ask.mockResolvedValue({ success: true, aiChat: { id: 9, response: 'Start with the numbers.' } });
});

const KINDS = [
	['story', 'situation', generateProfileStory],
	['cheat sheet', 'content', generateProfileCheatSheet],
	['post', 'content', generateProfilePost]
] as const;

describe.each(KINDS)('advice on a %s', (_, column, generate) => {
	it('clears the draft it takes the place of', async () => {
		expect(await generate(3, { mode: 'advice', leftByAi: true })).toMatchObject({ success: true });
		expect(written[0]).toMatchObject({ [column]: null });
	});

	it('leaves a text that was saved while the AI was answering', async () => {
		engine.latestContent.mockResolvedValue('Typed meanwhile.');
		await generate(3, { mode: 'advice', leftByAi: true });
		expect(written[0]).not.toHaveProperty(column);
	});

	it('leaves the applicant’s own text', async () => {
		await generate(3, { mode: 'advice' });
		expect(written[0]).not.toHaveProperty(column);
	});
});

describe.each([
	['letter', (left: boolean) => generateApplicationLetter(3, undefined, 'advice', left)],
	[
		'answer',
		(left: boolean) => generateApplicationQuestionAnswer(3, { mode: 'advice', leftByAi: left })
	]
])('advice on the text of an application: %s', (_, advise) => {
	it('lets the text follow the versions that are left, also when there are none', async () => {
		expect(await advise(true)).toMatchObject({ success: true });
		expect(engine.syncLiveText).toHaveBeenCalledWith(expect.anything(), 3, { emptied: true });
	});

	it('leaves the applicant’s own text', async () => {
		expect(await advise(false)).toMatchObject({ success: true });
		expect(engine.syncLiveText).not.toHaveBeenCalled();
	});
});

it('clears a cheat sheet on an application, which has no marks to follow', async () => {
	row.value.letter_type = 'cheat_sheet';
	await generateApplicationLetter(3, undefined, 'advice', true);
	expect(written[0]).toMatchObject({ content: null });
});

describe.each([
	['letter', 'letterContent', () => generateApplicationLetter(3, undefined, 'review')],
	['answer', 'answer', () => generateApplicationQuestionAnswer(3, { mode: 'review' })]
])('the first review of the text of an application: %s', (_, slot, review) => {
	it('reads the newest version, and the text when there is none', async () => {
		await review();
		expect(ask.mock.calls[0][2][slot]).toBe(DRAFT);
		engine.newestToRevise.mockResolvedValue('The newest one.');
		await review();
		expect(ask.mock.calls[1][2][slot]).toBe('The newest one.');
	});
});
