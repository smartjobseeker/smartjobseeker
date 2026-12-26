/**
 * Tests for the verb that writes a version of a text without changing the text.
 *
 * The property every one of these is about: nothing here may reach the column
 * the applicant reads. A version is a proposal in a timeline, the timeline is
 * where they accept it, and a test suite that only checked "a row was written"
 * would pass just as happily for an implementation that overwrote the letter.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serializeStarMarkdown } from '#lib/interview/star.ts';

vi.mock('#lib/server/db/index.ts', () => ({ db: {}, dbDirect: {} }));

const recordVersion = vi.fn();
/** The timeline, for the note that asks whether a version still waits. */
let entries: Record<string, unknown>[] = [];
const ensureBaselineVersion = vi.fn();
const readVersion = vi.fn();
const unuseVersion = vi.fn();

vi.mock('#lib/server/texts/version-marks.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/texts/version-marks.ts')>()),
	unuseVersion: (...args: unknown[]) => unuseVersion(...args)
}));

vi.mock('../entity-versions', async (importOriginal) => ({
	...(await importOriginal<typeof import('../entity-versions')>()),
	buildConversation: () => Promise.resolve(entries),
	readVersion: (...args: unknown[]) => readVersion(...args),
	recordVersion: (...args: unknown[]) => recordVersion(...args),
	ensureBaselineVersion: (...args: unknown[]) => ensureBaselineVersion(...args)
}));

/** One letter and one story, both on profile 12 and neither on 13. */
const ROWS: Record<string, Record<string, unknown>> = {
	'letter:3': {
		id: 3,
		label: 'Cover letter',
		applicationId: 44,
		committed: 'The letter as it was saved.',
		path: '/applications/44/texts/3'
	},
	'story:8': {
		id: 8,
		label: 'The migration',
		applicationId: null,
		committed: serializeStarMarkdown({ situation: 'It was slow.', task: 'Speed it up.' }),
		path: '/profile/stories/8'
	}
};

const nameUnnamedText = vi.fn();
/** What the trail looks like, per test. Empty by default. */
let trail: {
	count: number;
	content: string | null;
	waiting?: string;
	working?: string;
} | null = null;

vi.mock('#lib/server/texts/profile-texts.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/texts/profile-texts.ts')>()),
	nameUnnamedText: (...a: unknown[]) => nameUnnamedText(...a),
	readOwnedText: (kind: string, id: number, profileId: number) =>
		Promise.resolve(profileId === 12 ? (ROWS[`${kind}:${id}`] ?? null) : null),
	summarizeTextVersions: (_kind: string, ids: number[]) =>
		Promise.resolve(
			trail
				? new Map(
						ids.map((id) => [
							id,
							{
								count: trail!.count,
								latest: { id: 99, content: trail!.content, source: 'ai_revision', date: null },
								working: trail!.working
									? { id: 101, content: trail!.working }
									: { id: 99, content: trail!.content },
								waiting: trail!.waiting ? { id: 100, content: trail!.waiting } : null
							}
						])
					)
				: new Map()
		)
}));

const { TEXT_CAPABILITIES } = await import('../text-version-capabilities');
const { TEXT_KINDS, TEXT_READ_CHARS } = await import('#lib/server/texts/profile-texts.ts');
const setLetter = vi.spyOn(TEXT_KINDS.letter, 'setText').mockResolvedValue(undefined);
const setStory = vi.spyOn(TEXT_KINDS.story, 'setText').mockResolvedValue(undefined);
const SECTIONS = { situation: 'It was slow.', action: 'I tried:\nTask:\nboth' };
vi.spyOn(TEXT_KINDS.story.parts!, 'read').mockResolvedValue(SECTIONS);
const setSections = vi.spyOn(TEXT_KINDS.story.parts!, 'write').mockResolvedValue(undefined);
const { tierForWrite } = await import('#lib/server/mcp/tiers.ts');

const ACTOR = { profileId: 12, isStaff: false };
const LETTER = { id: 3, label: 'Cover letter', path: '/applications/44/texts/3' };
const STORY = { id: 8, label: 'The migration', path: '/profile/stories/8' };
/** What the feed hands a note: the collection, named the way the sidebar does. */
const PAGE = { name: 'Applications', path: '/applications' };

const letterVerb = TEXT_CAPABILITIES.add_letter_version;
const storyVerb = TEXT_CAPABILITIES.add_story_version;

beforeEach(() => {
	vi.clearAllMocks();
	trail = null;
	entries = [];
	recordVersion.mockResolvedValue({ id: 100, waiting: false });
});

describe('what it reads before writing', () => {
	it('takes the saved text when the trail is empty', async () => {
		const current = await letterVerb.current(LETTER, ACTOR);
		expect(current.text).toBe('The letter as it was saved.');
		expect(current.versions).toBe(0);
		expect(current.latest_is_current).toBe(true);
	});

	it('takes the newest version when there is one, and says it is not the letter', async () => {
		// The same rule the app's own revision path follows: an agent revising
		// anything other than what the editor would revise is proposing against a
		// version of the letter nobody is looking at.
		trail = { count: 2, content: 'A version nobody has taken.' };
		const current = await letterVerb.current(LETTER, ACTOR);
		expect(current.text).toBe('A version nobody has taken.');
		expect(current.latest_is_current).toBe(false);
	});

	it('keeps a version that waits apart from what the letter says', async () => {
		trail = { count: 2, content: 'Mine.', waiting: 'Theirs.' };
		const current = await letterVerb.current(LETTER, ACTOR);
		expect(current).toMatchObject({
			text: 'Mine.',
			waiting_text: 'Theirs.',
			latest_is_current: false
		});
	});

	it('counts an advice turn as leaving the text where it was', async () => {
		trail = { count: 1, content: null };
		const current = await letterVerb.current(LETTER, ACTOR);
		expect(current.text).toBe('The letter as it was saved.');
		expect(current.latest_is_current).toBe(true);
	});

	it('does not resolve from a page, so the chat is never offered it', async () => {
		expect(await letterVerb.resolve(null, ACTOR)).toBeNull();
	});

	it('refuses a row on another profile', async () => {
		expect(await letterVerb.authorize(LETTER, ACTOR)).toBe(true);
		expect(await letterVerb.authorize(LETTER, { profileId: 13, isStaff: false })).toBe(false);
	});
});

describe('what it refuses', () => {
	it('refuses a version with no text', () => {
		const result = letterVerb.validate({ letter_content: '   ' }, { text: 'anything' });
		expect(result.ok).toBe(false);
	});

	it('refuses a version identical to the text it would replace', () => {
		const result = letterVerb.validate(
			{ letter_content: '  The letter as it was saved.  ' },
			{ text: 'The letter as it was saved.' }
		);
		expect(result).toMatchObject({ ok: false });
		expect('error' in result && result.error).toMatch(/word for word/);
	});

	it('refuses a story that only reformats the same STAR sections', () => {
		// Normalized before the comparison, or every re-serialization of a story
		// would read as a change and stack a version saying nothing.
		const result = storyVerb.validate(
			{ story_content: '**Situation**\nIt was slow.\n\n**Task**\nSpeed it up.' },
			{ text: ROWS['story:8'].committed }
		);
		expect(result).toMatchObject({ ok: false });
	});

	it('refuses to rewrite a text longer than one read', () => {
		// It came back in slices, so a rewrite is a rewrite of the first slice and
		// the rest would disappear with nothing saying so.
		const long = 'x'.repeat(TEXT_READ_CHARS + 1);
		const result = letterVerb.validate({ letter_content: 'a shorter letter' }, { text: long });
		expect(result).toMatchObject({ ok: false });
		expect('error' in result && result.error).toMatch(/longer than/);
	});

	it('accepts a real rewrite', () => {
		expect(
			letterVerb.validate({ letter_content: 'Something else entirely.' }, { text: 'The old one.' })
		).toEqual({ ok: true });
	});
});

describe('what it writes', () => {
	it('appends a version and touches nothing else', async () => {
		await letterVerb.apply(
			LETTER,
			{ letter_content: 'A tighter opening.', letter_note: 'Cut the throat-clearing.' },
			{ text: 'The letter as it was saved.' },
			ACTOR
		);

		// The baseline first: a letter written before the trail existed has no
		// rows, and without this the agent's version becomes the only one.
		expect(ensureBaselineVersion).toHaveBeenCalledBefore(recordVersion);
		expect(ensureBaselineVersion.mock.calls[0][2]).toBe('The letter as it was saved.');

		const [, version] = recordVersion.mock.calls[0];
		expect(version).toMatchObject({
			entityId: 3,
			content: 'A tighter opening.',
			source: 'agent_revision',
			aiFeedback: 'Cut the throat-clearing.'
		});
	});

	it('never puts words in the applicant’s own message', async () => {
		// `user_request` renders as their bubble in the timeline — editable and
		// resendable. What they asked an outside agent for was not said here.
		await letterVerb.apply(
			LETTER,
			{ letter_content: 'A tighter opening.', letter_note: 'Shorter.' },
			{ text: 'old' },
			ACTOR
		);
		expect(recordVersion.mock.calls[0][1].userRequest).toBeUndefined();
	});

	it('is the app’s own revision from the chat, with what they typed there', async () => {
		await letterVerb.apply(
			LETTER,
			{ letter_content: 'A tighter opening.', letter_note: 'Shorter.' },
			{ text: 'old' },
			ACTOR,
			{ source: 'chat', turn: { request: 'Make it shorter', aiChatId: 77 } }
		);
		expect(recordVersion.mock.calls[0][1]).toMatchObject({
			source: 'ai_revision',
			userRequest: 'Make it shorter',
			aiChatId: 77,
			aiFeedback: 'Shorter.'
		});
	});

	it('says which version it wrote, and that the letter has not changed when it waits', async () => {
		recordVersion.mockResolvedValue({ id: 100, waiting: true });
		const fields = { letter_content: 'A tighter opening.' };
		const written = await letterVerb.apply(LETTER, fields, { text: 'old', marks: true }, ACTOR);
		expect(written).toMatchObject({ version: 100, waiting: true });
		expect(letterVerb.appliedNote?.({ ...LETTER, ...written }, null)).toMatch(/has changed yet/);
		expect(recordVersion.mock.calls[0][1].approved).toBe(false);
		expect(setLetter).not.toHaveBeenCalled();
	});

	it('refuses the version that is already waiting, word for word', () => {
		const fields = { letter_content: 'A tighter opening.' };
		for (const key of ['waiting_text', 'draft_text']) {
			const state = { text: 'old', marks: true, [key]: 'A tighter opening.' };
			expect(letterVerb.validate!(fields, state)).toMatchObject({
				ok: false,
				error: expect.stringContaining('already waiting')
			});
		}
	});

	it('names a text that has no title yet', async () => {
		await storyVerb.apply(
			STORY,
			{ story_content: '## Situation\n\nIt broke.', story_suggested_title: ' The queue move ' },
			{ text: '' },
			ACTOR,
			{ source: 'chat', turn: { request: null, aiChatId: 77 } }
		);
		expect(nameUnnamedText).toHaveBeenCalledWith('story', 8, 'The queue move');
	});

	it('stores a story as canonical STAR markdown', async () => {
		await storyVerb.apply(
			STORY,
			{ story_content: 'Situation:\nIt broke.\n\nTask:\nFix it.' },
			{ text: 'old' },
			ACTOR
		);
		expect(recordVersion.mock.calls[0][1].content).toBe(
			serializeStarMarkdown({ situation: 'It broke.', task: 'Fix it.' })
		);
	});
});

describe('what it tells the agent afterwards', () => {
	it('calls an empty letter’s first version its draft, and says a story has not changed', () => {
		const note = letterVerb.appliedNote?.(LETTER, {
			name: 'letter',
			path: '/applications/44/texts/3'
		});
		expect(note).toContain('/applications/44/texts/3');
		expect(note).toMatch(/its draft now.* not a finished letter/);
		// The letter that is a cheat sheet has no final to mark.
		expect(letterVerb.appliedNote?.({ ...LETTER, marks: false }, null)).toMatch(/has changed yet/);
		expect(TEXT_CAPABILITIES.add_story_version.appliedNote?.(LETTER, null)).toMatch(
			/has changed yet/
		);
		expect(note).not.toMatch(/\bupdated\b(?!\.)/i);
	});

	it('never has the agent suggest deleting a version', () => {
		// A delete in the timeline is a rewind: it takes every later entry with
		// it. "Keep the new one and delete the old one" was said to an applicant
		// once, and following it would have deleted the new one as well.
		const note = letterVerb.appliedNote?.(LETTER, { name: 'letter', path: LETTER.path });
		expect(note).toMatch(/never tell them to delete another version/i);
		expect(note).not.toMatch(/keeps or deletes/);
		expect(letterVerb.contract).toMatch(/Never suggest deleting a version/);
		expect(letterVerb.contract).toMatch(/every version after it/);
	});

	it('says the same thing to the applicant, without the agent’s instructions', async () => {
		// The feed renders this one. `appliedNote` ends by telling the agent what
		// to say, which is prose addressed to somebody else — showing it to the
		// applicant hands them a script for a conversation they are not in.
		const note = await letterVerb.applicantNote?.(LETTER, PAGE, ACTOR, {
			letter_content: 'A version nobody has taken.'
		});
		expect(note).toMatch(/still says what it said/);
		expect(note).toMatch(/use it if you want it/);
		expect(note).not.toMatch(/delete/i);
		expect(note).toContain('Applications page');
		expect(note).not.toMatch(/tell them/i);
	});

	it('says the version was taken once the letter says it', async () => {
		// The whole reason this reads rather than computes. Nothing records that a
		// version was accepted, so the note asks the question the timeline badge
		// and `latest_is_current` ask: is what this change proposed what the text
		// says now.
		const note = await letterVerb.applicantNote?.(LETTER, PAGE, ACTOR, {
			letter_content: 'The letter as it was saved.'
		});
		expect(note).toMatch(/says this now/);
		expect(note).not.toMatch(/waiting/);
	});

	it('says of an answer whether the version waits or was passed over', async () => {
		ROWS['question:5'] = {
			id: 5,
			label: 'Why us?',
			applicationId: 44,
			committed: 'Mine.',
			marks: true,
			path: '/applications/44/texts/questions/5'
		};
		const note = () =>
			TEXT_CAPABILITIES.add_question_version.applicantNote?.(
				{ id: 5, label: 'Why us?' },
				PAGE,
				ACTOR,
				{
					question_content: 'Theirs.'
				}
			);
		entries = [
			{ versionId: 1, content: 'Mine.' },
			{ versionId: 2, content: 'Theirs.', waiting: true }
		];
		expect(await note()).toMatch(/still says what it said.* waiting/);
		entries.push({ versionId: 3, content: 'Mine.' });
		expect(await note()).toMatch(/Another one is your answer now/);
	});

	it('folds line endings, so a CRLF copy is not a waiting version', async () => {
		// The failure same-text.ts was written for, reaching this note too: a text
		// saved with CRLF against a version written with LF is the same prose, and
		// comparing raw would put a waiting version on a letter that already says
		// it. Same `sameText` as the other four surfaces, for that reason.
		const note = await letterVerb.applicantNote?.(LETTER, PAGE, ACTOR, {
			letter_content: 'The letter as it was saved.\r\n'
		});
		expect(note).toMatch(/says this now/);
	});

	it('says so when the text is gone rather than guessing', async () => {
		const note = await letterVerb.applicantNote?.(
			LETTER,
			PAGE,
			{ profileId: 13, isStaff: false },
			{
				letter_content: 'Anything.'
			}
		);
		expect(note).toMatch(/has been deleted/);
	});

	it('is offered where the feed has no undo, which is why the feed asks', () => {
		// A version that only joined the timeline: nothing to put back, so the feed
		// falls through to naming a page, and the note is what it says instead.
		expect(letterVerb.canRevert!({})).toBe(false);
		expect(letterVerb.applicantNote).toBeDefined();
	});
});

describe('how much friction it earns', () => {
	it('is additive even over a letter that is already written', () => {
		// The generic grading calls a write over a non-empty field an overwrite,
		// which is right for a column and wrong for an append. `add_` is checked
		// first, and this is the test that says so on purpose rather than by luck.
		expect(
			tierForWrite({
				capability: 'add_letter_version',
				current: { text: 'A letter the applicant wrote themselves.' },
				fields: { letter_content: 'A rewrite.' },
				recentDirectWrites: 0
			})
		).toMatchObject({ tier: 1 });
	});

	it('still becomes a request once an agent has been busy', () => {
		expect(
			tierForWrite({
				capability: 'add_letter_version',
				current: { text: 'anything' },
				fields: { letter_content: 'A rewrite.' },
				recentDirectWrites: 20
			})
		).toMatchObject({ tier: 2 });
	});
});

describe('a version the applicant approves', () => {
	beforeEach(() => {
		ROWS['letter:3'].marks = true;
	});
	afterEach(() => {
		delete ROWS['letter:3'].marks;
	});

	const fields = { letter_content: 'A tighter opening.' };
	const storyFields = { story_content: '## Situation\n\nIt broke.' };
	const draft = { text: 'old', committed: 'old', marks: true, status: 'draft' };
	const filing = { source: 'mcp', approval: {} } as const;
	const approving = (stored: Record<string, unknown>) =>
		({ source: 'mcp', approval: { stored } }) as const;

	it('records the text it takes the place of, which is what the request shows', async () => {
		const stored = await letterVerb.beforeImage!(LETTER, draft, ACTOR, fields, filing);
		expect(stored).toEqual({ letter_content: 'old' });
		expect(letterVerb.approvalNote!(stored)).toMatch(/makes this the letter, in place of/);
		expect(letterVerb.canRevert!(stored)).toBe(true);
		// So a text that changed since is caught, as for any other field.
		expect(letterVerb.guardedKeys).toContain('letter_content');
	});

	it('becomes the letter', async () => {
		await letterVerb.apply(LETTER, fields, draft, ACTOR, approving({ letter_content: 'old' }));
		expect(recordVersion.mock.calls[0][1].approved).toBe(true);
		// The marks move the text (`syncLiveText`), not this.
		expect(setLetter).not.toHaveBeenCalled();
	});

	it('is put in use on a story, whose versions carry no marks', async () => {
		const current = { text: 'old', committed: 'old', marks: false };
		await storyVerb.apply(STORY, storyFields, current, ACTOR, approving({ story_content: 'old' }));
		expect(setStory).toHaveBeenCalledWith(8, 12, expect.stringContaining('It broke.'));
	});

	it('takes the place of a final one, which the request says', async () => {
		const current = { ...draft, status: 'final' };
		const stored = await letterVerb.beforeImage!(LETTER, current, ACTOR, fields, filing);
		expect(stored).toEqual({ letter_content: 'old', status: 'final' });
		expect(letterVerb.approvalNote!(stored)).toMatch(/the version you marked final.*draft again/);
		expect(letterVerb.canRevert!(stored)).toBe(true);

		await letterVerb.apply(LETTER, fields, current, ACTOR, approving(stored));
		expect(recordVersion.mock.calls[0][1].approved).toBe(true);
	});

	it.each(['final', 'sent'])('only joins the timeline once one was sent (%s)', async (status) => {
		const current = { ...draft, status, went_out: true };
		const stored = await letterVerb.beforeImage!(LETTER, current, ACTOR, fields, filing);
		expect(stored).toEqual({ status });
		expect(letterVerb.approvalNote!(stored)).toContain(`marked ${status}`);
		expect(letterVerb.canRevert!(stored)).toBe(false);

		await letterVerb.apply(LETTER, fields, current, ACTOR, approving(stored));
		expect(recordVersion.mock.calls[0][1].approved).toBe(false);
	});

	it('goes on only adding where that is what the request said', async () => {
		// Filed on a final letter, or before approving did more, and a draft by now.
		for (const stored of [{ status: 'final' }, {}]) {
			const context = approving(stored);
			expect(await letterVerb.beforeImage!(LETTER, draft, ACTOR, fields, context)).toEqual(stored);
			await letterVerb.apply(LETTER, fields, draft, ACTOR, context);
			expect(recordVersion.mock.lastCall![1].approved).toBe(false);
		}
	});

	it('is nothing to undo when it was written directly', async () => {
		expect(await letterVerb.beforeImage!(LETTER, draft, ACTOR, fields, { source: 'mcp' })).toEqual(
			{}
		);
		await expect(letterVerb.revert!({ ...LETTER, version: 100 }, {}, ACTOR)).rejects.toThrow(
			/nothing to undo/
		);
	});

	it('waits again on a letter when the change is undone', async () => {
		await letterVerb.revert!({ ...LETTER, version: 100 }, { letter_content: 'old' }, ACTOR);
		expect(unuseVersion).toHaveBeenCalledWith(expect.anything(), 3, 100, 'letter');
	});

	it('puts the old text of a story back, but not over what was written since', async () => {
		const written = { ...STORY, version: 100 };
		readVersion.mockResolvedValue({ id: 100, content: ROWS['story:8'].committed });
		await storyVerb.revert!(written, { story_content: 'old' }, ACTOR);
		expect(setStory).toHaveBeenCalledWith(8, 12, 'old');

		setStory.mockClear();
		readVersion.mockResolvedValue({ id: 100, content: 'Something else.' });
		await expect(storyVerb.revert!(written, { story_content: 'old' }, ACTOR)).rejects.toThrow(
			/no longer says this version/
		);
		expect(setStory).not.toHaveBeenCalled();
	});

	it('records the sections of a story it replaces, and puts those back', async () => {
		const image = await storyVerb.beforeImage!(STORY, { committed: 'old' }, ACTOR, storyFields, {
			source: 'mcp',
			approval: {}
		});
		expect(image).toEqual({ story_content: 'old', text_parts: SECTIONS });

		readVersion.mockResolvedValue({ id: 100, content: ROWS['story:8'].committed });
		await storyVerb.revert!({ ...STORY, version: 100 }, image, ACTOR);
		expect(setSections).toHaveBeenCalledWith(8, 12, SECTIONS);
		expect(setStory).not.toHaveBeenCalled();
	});
});
