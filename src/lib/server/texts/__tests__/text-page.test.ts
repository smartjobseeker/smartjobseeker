/**
 * The form actions every text page shares: whose text it is, what a save is
 * compared with, and when a delete moves the live text.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The day the application was sent, as the one query here asks it. */
let applicationSentOn: string | null = null;
vi.mock('#lib/server/db/index.ts', () => {
	const rows = { limit: async () => [{ on: applicationSentOn }] };
	const dbDirect = { select: () => ({ from: () => ({ where: () => rows }) }) };
	return { db: {}, dbDirect };
});

const selected = vi.fn();
vi.mock('#lib/server/profile/selected-profile.ts', () => ({
	getSelectedProfileId: () => selected()
}));

const engine = vi.hoisted(() => ({
	deleteVersionEntry: vi.fn(),
	ensureBaselineVersion: vi.fn(),
	latestContent: vi.fn(),
	recordVersionIfChanged: vi.fn(),
	scoreVersionUse: vi.fn(),
	trimVersionsAfter: vi.fn(),
	versionRefusal: vi.fn()
}));
vi.mock('#lib/server/ai-chat/entity-versions.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/ai-chat/entity-versions.ts')>()),
	...engine
}));
const drafts = vi.hoisted(() => ({ clearSavedDraft: vi.fn(), readDraft: vi.fn() }));
vi.mock('../text-drafts', () => drafts);
const marks = vi.hoisted(() => ({ markVersion: vi.fn(), markedVersions: vi.fn() }));
vi.mock('../version-marks', () => marks);
const setThread = vi.fn();
vi.mock('../profile-texts', async (importOriginal) => ({
	...(await importOriginal<typeof import('../profile-texts')>()),
	setTextThread: (...a: unknown[]) => setThread(...a)
}));

import { SentVersionError, UnseenVersionError } from '#lib/server/ai-chat/entity-versions.ts';
import { TEXT_KINDS, type TextKind } from '../profile-texts';
import { versionActions } from '../text-page';

let row: {
	id: number;
	applicationId: number | null;
	committed: string | null;
	marks?: boolean;
} | null;
const setText = vi.fn();

beforeEach(() => {
	vi.clearAllMocks();
	selected.mockResolvedValue(12);
	applicationSentOn = null;
	marks.markedVersions.mockResolvedValue([]);
	engine.versionRefusal.mockResolvedValue(null);
	row = { id: 3, applicationId: null, committed: 'What it says.' };
	for (const kind of ['letter', 'story', 'post'] as const) {
		vi.spyOn(TEXT_KINDS[kind], 'read').mockImplementation(async (id, profileId) =>
			row && id === row.id && profileId === 12 ? { ...row, label: 'It', path: '/it' } : null
		);
		vi.spyOn(TEXT_KINDS[kind], 'setText').mockImplementation(setText);
	}
});

function run(
	action: 'save' | 'applyVersion' | 'markVersion' | 'deleteEntry',
	fields: Record<string, string>,
	{ kind = 'post' as TextKind, params = { id: '3' } as Record<string, string>, user = true } = {}
) {
	const actions = versionActions(kind, (p) =>
		kind === 'letter' ? { id: p.letterId, applicationId: p.id } : { id: p.id }
	);
	const form = new FormData();
	for (const [name, value] of Object.entries(fields)) form.set(name, value);
	return actions[action]({
		params,
		locals: { user: user ? { id: 'user-1' } : null },
		cookies: {},
		request: { formData: async () => form }
	} as never);
}

describe('whose text it is', () => {
	it.each(['save', 'applyVersion', 'markVersion', 'deleteEntry'] as const)(
		'%s writes nothing for a stranger, a missing text or someone signed out',
		async (action) => {
			const fields = { content: 'New.', versionId: '5', mark: 'final' };
			expect(await run(action, fields, { user: false })).toMatchObject({ status: 401 });
			expect(await run(action, fields, { params: { id: 'x' } })).toMatchObject({ status: 400 });
			selected.mockResolvedValue(13);
			expect(await run(action, fields)).toMatchObject({ status: 404 });
			expect(setText).not.toHaveBeenCalled();
			expect(engine.deleteVersionEntry).not.toHaveBeenCalled();
			expect(marks.markVersion).not.toHaveBeenCalled();
		}
	);

	it('does not answer for a letter under another application’s address', async () => {
		row = { ...row!, applicationId: 16 };
		const save = (application: string) =>
			run(
				'save',
				{ content: 'Dear' },
				{ kind: 'letter', params: { id: application, letterId: '3' } }
			);
		expect(await save('17')).toMatchObject({ status: 404 });
		expect(await save('16')).toEqual({ success: true });
	});
});

describe('save', () => {
	it('writes nothing when the text cannot take another version, and says why', async () => {
		engine.versionRefusal.mockResolvedValue('This text has 1000 versions.');
		expect(await run('save', { content: 'New.' })).toMatchObject({
			status: 400,
			data: { error: 'This text has 1000 versions.' }
		});
		expect(setText).not.toHaveBeenCalled();
		expect(engine.recordVersionIfChanged).not.toHaveBeenCalled();
	});

	it('keeps the text from before the trail, and records the new one against it', async () => {
		await run('save', { content: '  New.  ' });
		expect(engine.ensureBaselineVersion).toHaveBeenCalledWith(
			TEXT_KINDS.post.versions,
			3,
			'What it says.'
		);
		expect(setText).toHaveBeenCalledWith(3, 12, 'New.');
		expect(engine.recordVersionIfChanged).toHaveBeenCalledWith(
			TEXT_KINDS.post.versions,
			expect.objectContaining({ newContent: 'New.', previousContent: 'What it says.' })
		);
	});

	it('onto an earlier version compares with what is left', async () => {
		engine.trimVersionsAfter.mockResolvedValue({ remainingContent: 'New.' });
		await run('save', { content: 'New.', deleteAfterVersionId: '7', lastShownId: '9' });
		expect(engine.trimVersionsAfter).toHaveBeenCalledWith(TEXT_KINDS.post.versions, 3, 7, 9);
		expect(engine.recordVersionIfChanged.mock.calls[0][1]).toMatchObject({
			previousContent: 'New.'
		});
	});

	it('onto an earlier version saves nothing when the page missed a newer one', async () => {
		engine.trimVersionsAfter.mockRejectedValue(new UnseenVersionError());
		const save = () => run('save', { content: 'New.', deleteAfterVersionId: '7' });
		expect(await save()).toMatchObject({
			status: 409,
			data: { error: expect.stringContaining('newer version') }
		});
		// From a page of before it was asked what it showed.
		expect(engine.trimVersionsAfter.mock.calls[0][3]).toBeUndefined();
		expect(setText).not.toHaveBeenCalled();
		expect(engine.recordVersionIfChanged).not.toHaveBeenCalled();
		expect(drafts.clearSavedDraft).not.toHaveBeenCalled();
	});

	it('stores a story as its headings, and an emptied text as none', async () => {
		await run('save', { content: '## Situation\r\n\r\nIt broke.\n\n## Task\n' }, { kind: 'story' });
		expect(setText).toHaveBeenCalledWith(3, 12, '## Situation\nIt broke.');
		await run('save', { content: '  ' });
		expect(setText).toHaveBeenLastCalledWith(3, 12, null);
	});
});

describe('the draft of a saved text', () => {
	it('is compared with what was typed, not with how the version is stored', async () => {
		await run('save', { content: ' ## Situation\n\nIt broke. ' }, { kind: 'story' });
		expect(drafts.clearSavedDraft).toHaveBeenCalledWith('story', 3, '## Situation\n\nIt broke.');
	});

	it('is left alone when nothing is saved', async () => {
		await run('applyVersion', { content: 'Older.' });
		selected.mockResolvedValue(13);
		await run('save', { content: 'New.' });
		expect(drafts.clearSavedDraft).not.toHaveBeenCalled();
	});
});

describe('applyVersion and deleteEntry', () => {
	it('uses a version without recording another', async () => {
		expect(await run('applyVersion', { content: '' })).toMatchObject({ status: 400 });
		await run('applyVersion', { content: 'Older.' });
		expect(setText).toHaveBeenCalledWith(3, 12, 'Older.');
		expect(engine.recordVersionIfChanged).not.toHaveBeenCalled();
	});

	it('moves the live text only when the delete took it', async () => {
		const outcome = { existed: true, aiChatId: 4, liveContent: 'Older.', rewind: false };
		engine.deleteVersionEntry.mockResolvedValue(outcome);
		await run('deleteEntry', { versionId: '9', scope: 'response', lastShownId: '11' });
		expect(engine.deleteVersionEntry.mock.calls[0][3]).toEqual({
			scope: 'response',
			committedContent: 'What it says.',
			lastShownId: 11
		});
		expect(setThread).toHaveBeenCalledWith('post', 3, 4);
		expect(setText).not.toHaveBeenCalled();

		engine.deleteVersionEntry.mockResolvedValue({ ...outcome, rewind: true });
		await run('deleteEntry', { versionId: '9', scope: 'turn' });
		expect(setText).toHaveBeenCalledWith(3, 12, 'Older.');
	});

	it('says so when the version is gone', async () => {
		engine.deleteVersionEntry.mockResolvedValue({ existed: false });
		expect(await run('deleteEntry', { versionId: '9' })).toMatchObject({ status: 404 });
		expect(setThread).not.toHaveBeenCalled();
	});
});

describe('a letter, whose text follows its versions’ marks', () => {
	const letter = { kind: 'letter' as const, params: { id: '16', letterId: '3' } };
	beforeEach(() => {
		row = { id: 3, applicationId: 16, committed: 'The final one.', marks: true };
		engine.latestContent.mockResolvedValue('A newer draft.');
	});

	it('saves a draft against the newest version, and leaves the text to the marks', async () => {
		expect(await run('save', { content: 'The final one.' }, letter)).toEqual({ success: true });
		expect(engine.recordVersionIfChanged.mock.calls[0][1]).toMatchObject({
			newContent: 'The final one.',
			previousContent: 'A newer draft.'
		});
		expect(setText).not.toHaveBeenCalled();
		expect(await run('save', { content: ' ' }, letter)).toMatchObject({ status: 400 });
	});

	it('marks a version, and the text of a letter that has none yet', async () => {
		marks.markVersion.mockResolvedValue(true);
		await run('markVersion', { versionId: '9', mark: 'final' }, letter);
		await run('markVersion', { versionId: '-1', mark: 'sent' }, letter);
		const { versions } = TEXT_KINDS.letter;
		expect(marks.markVersion.mock.calls).toEqual([
			[versions, 3, 9, 'final', 'The final one.', undefined],
			[versions, 3, null, 'sent', 'The final one.', undefined]
		]);

		marks.markVersion.mockResolvedValue(false);
		expect(await run('markVersion', { versionId: '9', mark: 'final' }, letter)).toMatchObject({
			status: 404
		});
	});

	it('dates a text the day its application went out, unless it went out before', async () => {
		marks.markVersion.mockResolvedValue(true);
		applicationSentOn = '2026-12-20';
		await run('markVersion', { versionId: '9', mark: 'sent' }, letter);
		expect(marks.markVersion.mock.lastCall?.[5]).toBe('2026-12-20');

		marks.markedVersions.mockResolvedValue([{ sent_on: '2026-12-20' }]);
		await run('markVersion', { versionId: '10', mark: 'sent' }, letter);
		expect(marks.markVersion.mock.lastCall?.[5]).toBeUndefined();
	});

	it('takes no other mark, and none on a text without them', async () => {
		expect(await run('markVersion', { versionId: '9', mark: 'best' }, letter)).toMatchObject({
			status: 400
		});
		row = { ...row!, marks: false };
		expect(await run('markVersion', { versionId: '9', mark: 'final' }, letter)).toMatchObject({
			status: 400
		});
		expect(marks.markVersion).not.toHaveBeenCalled();
	});

	it('says why a version that was sent is not deleted', async () => {
		engine.deleteVersionEntry.mockRejectedValue(new SentVersionError());
		expect(await run('deleteEntry', { versionId: '9' }, letter)).toMatchObject({
			status: 409,
			data: { error: expect.stringContaining('Not sent') }
		});
	});
});
