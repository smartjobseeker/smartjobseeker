/**
 * The text open beside the chat: whose it has to be, what the
 * prompt says about it, and the tool that writes it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

let row: Record<string, unknown> | null = null;
let letter: Record<string, unknown> | undefined;
/** The story, cheat sheet or post, as its own table has it. */
let own: Record<string, unknown> | undefined;
let subject = { label: null as string | null, material: '' };
let trail: Record<string, unknown> | undefined;
let requests: { request: string }[] = [];

vi.mock('#lib/server/db/index.ts', () => {
	const chain = {
		from: () => chain,
		where: () => chain,
		orderBy: () => chain,
		limit: () => Promise.resolve(requests)
	};
	return {
		dbDirect: {
			select: () => chain,
			query: {
				application_letters: { findFirst: () => Promise.resolve(letter) },
				project_stories: { findFirst: () => Promise.resolve(own) },
				cheat_sheets: { findFirst: () => Promise.resolve(own) },
				posts: { findFirst: () => Promise.resolve(own) }
			}
		}
	};
});
vi.mock('#lib/server/texts/letter-email.ts', () => ({
	replyToText: () => Promise.resolve(letter?.reply_to_record_id ? '## The message it answers' : '')
}));
vi.mock('#lib/server/posts/subject.ts', () => ({
	readPostSubject: () => Promise.resolve(subject)
}));
vi.mock('#lib/server/profile/project-stories.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/profile/project-stories.ts')>()),
	storySubjectLine: () => Promise.resolve('About the applicant’s role at Acme Corp.')
}));
vi.mock('#lib/server/texts/profile-texts.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/texts/profile-texts.ts')>()),
	readOwnedText: () => Promise.resolve(row),
	summarizeTextVersions: () => Promise.resolve(new Map(trail ? [[3, trail]] : []))
}));

import { CAPABILITIES } from '../capabilities';
import type { TextKind } from '#lib/server/texts/profile-texts.ts';
import { openTextTool, resolveOpenText } from '../open-text';
import { TEXT_CAPABILITY_NAMES } from '../text-version-capabilities';

const actor = { profileId: 12, isStaff: false };
const onApplication = (kind: TextKind) => kind === 'letter' || kind === 'question';
const open = (kind: TextKind = 'letter') =>
	resolveOpenText(kind, 3, onApplication(kind) ? 16 : null, actor);
const promptOf = async (kind?: TextKind) => (await open(kind))!.prompt;
/** A text on the profile instead of on an application. */
const onProfile = (label: string, fields: Record<string, unknown> = {}) => {
	row = { ...row, label, applicationId: null, path: '/profile/x/3' };
	own = { id: 3, title: label, ...fields };
};

beforeEach(() => {
	row = {
		id: 3,
		label: 'Cover letter',
		applicationId: 16,
		committed: null,
		path: '/applications/16/texts/3'
	};
	letter = { letter_type: 'cover_letter', application_id: 16, reply_to_record_id: null };
	trail = undefined;
	requests = [];
	own = undefined;
	subject = { label: null, material: '' };
	for (const name of TEXT_CAPABILITY_NAMES) {
		vi.spyOn(CAPABILITIES[name], 'current').mockResolvedValue({ text: '' });
	}
});

const holds = (text: string) =>
	vi.spyOn(CAPABILITIES.add_letter_version, 'current').mockResolvedValue({ text });

describe('whose text it is', () => {
	it('is nobody’s when the profile does not own it', async () => {
		row = null;
		expect(await open()).toBeNull();
	});

	it('is not open on an application it does not belong to', async () => {
		row = { ...row, applicationId: 17 };
		expect(await open()).toBeNull();
	});

	it('makes the version verb live on that one row, with the page it is on', async () => {
		expect((await open())!.live).toMatchObject({
			capability: 'add_letter_version',
			targets: [{ id: 3, label: 'Cover letter', path: '/applications/16/texts/3' }]
		});
	});
});

describe('what the prompt says', () => {
	it('says an empty letter is empty, and how a cover letter is written', async () => {
		const prompt = await promptOf();
		expect(prompt).toContain('the cover letter is empty');
		expect(prompt).toContain('3-4 paragraphs max');
		expect(prompt).toContain('text_id 3');
	});

	it('prints the newest version whole, and that a change starts from it when unused', async () => {
		holds('Dear Acme, I build things.');
		trail = { count: 2, latest: { id: 9, source: 'manual_edit' } };
		row = { ...row, committed: 'Dear Acme,' };
		const prompt = await promptOf();
		expect(prompt).toContain('(version 2, written by the user themselves)');
		expect(prompt).toContain('Dear Acme, I build things.');
		expect(prompt).toContain('still a change to this one');
	});

	it('says nothing about picking a version that is the letter already', async () => {
		holds('Dear Acme,');
		trail = { count: 1, latest: { id: 9, source: 'ai_revision' } };
		row = { ...row, committed: 'Dear Acme,\r\n' };
		expect(await promptOf()).not.toContain('has not picked this version');
	});

	it('repeats what they asked for earlier, oldest first', async () => {
		requests = [{ request: 'Mention the\nmigration' }, { request: 'No rate' }];
		const prompt = await promptOf();
		expect(prompt.indexOf('- No rate')).toBeLessThan(prompt.indexOf('- Mention the migration'));
	});

	it('does not print a text too long to rewrite', async () => {
		holds('x'.repeat(60_001));
		const prompt = await promptOf();
		expect(prompt).toContain('too long for you to rewrite whole');
		expect(prompt.length).toBeLessThan(10_000);
	});

	it('gives an email the message it answers', async () => {
		letter = { ...letter, letter_type: 'email', reply_to_record_id: 5 };
		const prompt = await promptOf();
		expect(prompt).toContain('### The message it answers');
		expect(prompt).toContain('Answer EVERY question in it');
	});

	it('keeps a version that waits apart from the letter it works on', async () => {
		row = { ...row, committed: 'Mine.', marks: true };
		trail = {
			count: 2,
			latest: { id: 1, content: 'Mine.', source: 'manual_edit' },
			waiting: { id: 2, content: 'Theirs.', source: 'agent_revision' },
			waitingFromApp: { id: 2, content: 'Theirs.', source: 'agent_revision' }
		};
		holds('Mine.');
		const [now, waiting] = (await promptOf()).split('### A version that is waiting');
		expect(now).toContain('Mine.');
		expect(now).not.toContain('Theirs.');
		expect(waiting).toContain('has not used it');
		expect(waiting).toContain('Theirs.');
	});

	it('goes on from its own version that waits, and says what makes it the letter', async () => {
		row = { ...row, committed: 'Mine.', marks: true };
		const own = { id: 2, content: 'Shorter.', source: 'ai_revision' };
		trail = {
			count: 2,
			latest: { id: 1, content: 'Mine.', source: 'manual_edit' },
			working: own,
			waiting: own
		};
		vi.spyOn(CAPABILITIES.add_letter_version, 'current').mockResolvedValue({
			text: 'Mine.',
			draft_text: 'Shorter.',
			status: 'draft'
		});
		const prompt = await promptOf();
		expect(prompt).toContain('### The version you are working on (version 2, written by you');
		expect(prompt).toContain('Shorter.');
		expect(prompt).not.toContain('Mine.');
		expect(prompt).not.toContain('### A version that is waiting');
		expect(prompt).toContain('until they press "Use" on this one');
		expect(prompt).toContain('it is their cover letter once they press "Use" on it');
	});

	it('still shows an app’s version that waits once the assistant wrote one after it', async () => {
		row = { ...row, committed: 'Mine.', marks: true };
		const own = { id: 3, content: 'Shorter.', source: 'ai_revision' };
		trail = {
			count: 3,
			latest: { id: 1, content: 'Mine.', source: 'manual_edit' },
			working: own,
			waiting: own,
			waitingFromApp: { id: 2, content: 'Theirs.', source: 'agent_revision' }
		};
		vi.spyOn(CAPABILITIES.add_letter_version, 'current').mockResolvedValue({
			text: 'Mine.',
			draft_text: 'Shorter.',
			status: 'draft'
		});
		const [now, waiting] = (await promptOf()).split('### A version that is waiting');
		expect(now).toContain('Shorter.');
		expect(waiting).toContain('before you wrote the one above');
		expect(waiting).toContain('Theirs.');
	});

	it('says a first draft is the letter at once, and that a marked one stays', async () => {
		row = { ...row, marks: true };
		expect(await promptOf()).toContain('this becomes its first draft at once');

		row = { ...row, committed: 'Mine.' };
		vi.spyOn(CAPABILITIES.add_letter_version, 'current').mockResolvedValue({
			text: 'Newer.',
			status: 'final',
			went_out: true
		});
		trail = { count: 2, latest: { id: 2, content: 'Newer.', source: 'manual_edit' } };
		const prompt = await promptOf();
		expect(prompt).toContain('marked an earlier version as final');
		expect(prompt).toContain('stays the version they marked final');
		expect(prompt).not.toContain('press "Use"');
	});

	it('has a new version of a final letter wait for "Use", which makes it a draft', async () => {
		row = { ...row, marks: true, committed: 'Mine.' };
		const current = vi.spyOn(CAPABILITIES.add_letter_version, 'current');
		current.mockResolvedValue({ text: 'Mine.', status: 'final' });
		trail = { count: 1, latest: { id: 1, content: 'Mine.', source: 'manual_edit' } };
		const first = await promptOf();
		expect(first).toContain('press "Use"');
		expect(first).toContain('makes it a draft again');
		expect(first).not.toContain('This version waits');

		// The assistant's own after it waits; one the user passed over does not.
		current.mockResolvedValue({ text: 'Mine.', draft_text: 'Shorter.', status: 'final' });
		expect(await promptOf()).toContain('This version waits');
		current.mockResolvedValue({ text: 'Newer.', status: 'final' });
		expect(await promptOf()).toContain('marked an earlier version as final');
	});

	it('gives an answer its question whole, and the length rule', async () => {
		row = { ...row, label: 'Notice…', prompt: 'Notice period, and when could you start?' };
		const prompt = await promptOf('question');
		expect(prompt).toContain('Notice period, and when could you start?');
		expect(prompt).toContain('1-2 sentences');
	});

	it('gives a story what it is about and its headings, and pins its project', async () => {
		onProfile('The queue move', { category: 'problem_solving', side_project_id: 5 });
		const { prompt, topic, context } = (await open('story'))!;
		expect(prompt).toContain('Working title: The queue move');
		expect(prompt).toContain('Acme Corp');
		expect(prompt).toContain('"## Situation"');
		expect(topic).toContain('problem solving');
		expect(context.sourceOptions).toEqual({
			projects: { pinned: { kind: 'side_project', id: 5 } }
		});
	});

	it('does not take a cheat sheet for every interview for one on an application', async () => {
		onProfile('System design topics');
		const prompt = await promptOf('cheat_sheet');
		expect(prompt).toContain('Topic / title: System design topics');
		expect(prompt).toContain('not for one job');
		expect(prompt).not.toContain('When records of earlier rounds are provided');
	});

	it('gives a post its material, and leaves the post out of its own evidence', async () => {
		onProfile('Moving off cron');
		subject = { label: 'Payments migration', material: '### Their notes\n\nWe used a queue.' };
		const { prompt, context } = (await open('post'))!;
		expect(prompt).toContain('About: Payments migration');
		expect(prompt).toContain('We used a queue.');
		expect(context.excludePostId).toBe(3);
	});

	it('has a post with nothing to go on ask for material, and write no version', async () => {
		onProfile('Moving off cron');
		const prompt = await promptOf('post');
		expect(prompt).toContain('not linked to a story or a project');
		expect(prompt).toContain('add NO version');
	});

	it.each([
		['letter', 'cover_letter', 'Ready to send'],
		['letter', 'email', 'Ready to send'],
		['letter', 'cheat_sheet', 'Ready to use'],
		['question', '', 'Ready to send'],
		['story', '', 'Ready to use'],
		['cheat_sheet', '', 'Ready to use'],
		['post', '', 'Ready to publish']
	] as const)('has a review of a %s %s say "%s" or "Fix first"', async (kind, type, ready) => {
		if (onApplication(kind)) letter = { ...letter, letter_type: type };
		else onProfile('A title');
		const review = (await promptOf(kind)).split('### When they ask for a review of it')[1];
		expect(review).toContain(`"**${ready}**" or "**Fix first**"`);
	});

	it.each(['story', 'cheat_sheet', 'post'] as const)(
		'names no key of the page editor’s JSON for a %s on the profile',
		async (kind) => {
			onProfile('A title');
			expect(await promptOf(kind)).not.toMatch(
				/"(?:feedback|text|revisedText)"|revisedText|below\)/
			);
		}
	);

	it.each(['cover_letter', 'email', 'cheat_sheet', 'question'])(
		'names no key of the page editor’s JSON for %s',
		async (type) => {
			letter = { ...letter, letter_type: type };
			const prompt = await promptOf(type === 'question' ? 'question' : 'letter');
			expect(prompt).not.toMatch(/"(?:feedback|text|revisedText)"|revisedText/);
		}
	);
});

describe('the tool', () => {
	it('takes the whole text and one account of it, and never says to stop', () => {
		const tool = openTextTool('add_letter_version');
		expect(Object.keys((tool.parameters as { properties: object }).properties)).toEqual([
			'text_id',
			'letter_content',
			'rationale'
		]);
		expect(tool.description).not.toContain('latest_is_current');
	});

	it('takes a title for the texts a New button starts without one', () => {
		const names = (capability: 'add_story_version' | 'add_question_version') =>
			Object.keys((openTextTool(capability).parameters as { properties: object }).properties);
		expect(names('add_story_version')).toContain('story_suggested_title');
		expect(names('add_question_version')).not.toContain('question_suggested_title');
	});
});
