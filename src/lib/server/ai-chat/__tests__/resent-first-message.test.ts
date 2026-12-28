/**
 * The message behind a first draft is edited and sent again, and this time the AI
 * answers with advice, or with nothing. The draft's version is gone while the row
 * still says it. It is not recorded as the applicant's own, and the row is never
 * cleared: a post can be published, and an empty answer is no reason to. That the draft
 * is a version again afterwards is `writeInPlaceOf`'s (replace-turn-db.test.ts).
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
	recordVersion: vi.fn()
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

type Mode = 'advice' | 'generate';
const KINDS = [
	[
		'letter',
		(mode: Mode, left?: boolean) => generateApplicationLetter(3, undefined, mode, left),
		'content'
	],
	[
		'answer',
		(mode: Mode, leftByAi?: boolean) => generateApplicationQuestionAnswer(3, { mode, leftByAi }),
		'answer'
	],
	[
		'story',
		(mode: Mode, leftByAi?: boolean) => generateProfileStory(3, { mode, leftByAi }),
		'situation'
	],
	[
		'cheat sheet',
		(mode: Mode, leftByAi?: boolean) => generateProfileCheatSheet(3, { mode, leftByAi }),
		'content'
	],
	[
		'post',
		(mode: Mode, leftByAi?: boolean) => generateProfilePost(3, { mode, leftByAi }),
		'content'
	]
] as const;

describe.each(KINDS)('a first message sent again on a %s', (_, send, column) => {
	it.each([
		['advice', 'advice', 'Start with the numbers.'],
		['an empty answer', 'generate', JSON.stringify({ text: '', feedback: '' })],
		['only spaces', 'generate', JSON.stringify({ text: ' \n', feedback: '' })]
	] as const)(
		'leaves the draft alone when the AI comes back with %s',
		async (_, mode, response) => {
			ask.mockResolvedValue({ success: true, aiChat: { id: 9, response } });
			expect(await send(mode, true)).toMatchObject({ success: true });
			expect(engine.ensureBaselineVersion).not.toHaveBeenCalled();
			expect(written[0]).not.toHaveProperty(column);
		}
	);

	it('keeps any other text as the applicant’s own', async () => {
		await send('advice');
		expect(engine.ensureBaselineVersion).toHaveBeenCalledWith(
			expect.anything(),
			3,
			expect.stringContaining(DRAFT)
		);
	});
});

it('leaves the text of a cheat sheet on an application when the answer is empty', async () => {
	// It has no marks, so what the generator writes is the text.
	row.value.letter_type = 'cheat_sheet';
	const answer = (text: string) =>
		ask.mockResolvedValue({ success: true, aiChat: { id: 9, response: JSON.stringify({ text }) } });
	answer('');
	await generateApplicationLetter(3, undefined, 'generate', true);
	expect(written[0]).not.toHaveProperty('content');
	answer('A new sheet.');
	await generateApplicationLetter(3, undefined, 'generate', true);
	expect(written[1]).toMatchObject({ content: 'A new sheet.' });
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
