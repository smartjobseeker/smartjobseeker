import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import DraftHarness from './__tests__/DraftHarness.svelte';
import { draftServer } from './__tests__/draft-server';
import type { StoredDraft } from './draft-types';
import type { TextDraft, TextDraftSource } from './text-draft.svelte';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const typed = (content: string) => ({ content, baseVersionId: 7 });
const theirs: StoredDraft = { ...typed('Theirs'), revision: 'theirs' };
const URL = '/api/texts/question/3/draft';

function open(source: Partial<TextDraftSource> = {}) {
	let draft!: TextDraft;
	const onReplaced = vi.fn();
	const { unmount } = render(DraftHarness, {
		source: { kind: 'question', id: 3, stored: null, ...source },
		onReplaced,
		ready: (d: TextDraft) => (draft = d)
	});
	return { draft, onReplaced, unmount };
}
const pause = () => vi.advanceTimersByTimeAsync(1000);

function show(state: 'visible' | 'hidden') {
	vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
	document.dispatchEvent(new Event('visibilitychange'));
	return vi.advanceTimersByTimeAsync(0);
}

describe('textDraft', () => {
	it('stores what is typed once typing pauses, and again on top of that', async () => {
		const server = draftServer();
		const { draft } = open();
		draft.set(typed('On'));
		draft.set(typed('One'));
		expect(draft.status).toBe('saving');
		await pause();
		draft.set(typed('One two'));
		await pause();
		expect(server.calls).toEqual([`PUT ${URL}`, `PUT ${URL}`]);
		expect(server.draft?.content).toBe('One two');
		expect(draft.status).toBe('saved');
	});

	it('writes one at a time, so a quick second write is not a conflict', async () => {
		const server = draftServer();
		const { draft } = open();
		draft.set(typed('One'));
		void draft.settle();
		draft.set(typed('Two'));
		await draft.settle();
		await pause();
		expect(server.draft?.content).toBe('Two');
		expect(draft.conflict).toBe(false);
	});

	it('removes the draft when the text is back to its version', async () => {
		const server = draftServer(theirs);
		const { draft } = open({ stored: theirs });
		draft.set(null);
		await pause();
		expect(server.draft).toBeNull();
	});

	it('creates a text that is not there yet, once, for the first write', async () => {
		const server = draftServer();
		const create = vi.fn(async () => 9);
		const { draft } = open({ id: null, create });
		await show('visible');
		expect(server.calls).toEqual([]);
		draft.set(typed('One'));
		await pause();
		draft.set(typed('Two'));
		await pause();
		expect(create).toHaveBeenCalledTimes(1);
		expect(server.calls[0]).toBe('PUT /api/texts/question/9/draft');
	});

	it('sends what waits when the page goes out of sight or away', async () => {
		const server = draftServer();
		const { draft, unmount } = open();
		draft.set(typed('One'));
		await show('hidden');
		expect(server.draft?.content).toBe('One');
		draft.set(typed('Two'));
		unmount();
		await vi.advanceTimersByTimeAsync(0);
		expect(server.draft?.content).toBe('Two');
	});

	it('keeps trying after a write that failed', async () => {
		const server = draftServer();
		const { draft } = open();
		server.down = true;
		draft.set(typed('One'));
		await pause();
		expect(draft.status).toBe('error');
		server.down = false;
		draft.retry();
		await pause();
		expect(server.draft?.content).toBe('One');
		expect(draft.status).toBe('saved');
	});
});

describe('textDraft with another window on the same text', () => {
	it('carries on from its draft when this tab is shown again', async () => {
		const server = draftServer();
		const { onReplaced } = open();
		server.draft = theirs;
		await show('visible');
		expect(onReplaced).toHaveBeenCalledWith(theirs);
		await show('visible');
		expect(onReplaced).toHaveBeenCalledTimes(1);
	});

	it('hears that the draft was finished there', async () => {
		const server = draftServer(theirs);
		const { draft, onReplaced } = open({ stored: theirs });
		server.draft = null;
		await show('visible');
		expect(onReplaced).toHaveBeenCalledWith(null);
		expect(draft.active).toBe(false);
	});

	it('overwrites nothing until the user chooses', async () => {
		const server = draftServer();
		const { draft, onReplaced } = open();
		server.draft = theirs;
		draft.set(typed('Mine'));
		await pause();
		expect(draft.conflict).toBe(true);
		draft.set(typed('Mine too'));
		await pause();
		expect(server.draft).toEqual(theirs);

		draft.keepMine();
		await pause();
		expect(server.draft?.content).toBe('Mine too');
		expect(draft.conflict).toBe(false);
		expect(onReplaced).not.toHaveBeenCalled();
	});

	it('shows the other draft when that is the choice', async () => {
		const server = draftServer();
		const { draft, onReplaced } = open();
		server.draft = theirs;
		draft.set(typed('Mine'));
		await pause();
		draft.takeTheirs();
		await pause();
		expect(onReplaced).toHaveBeenCalledWith(theirs);
		expect(server.draft).toEqual(theirs);
	});
});

describe('ending a draft', () => {
	it('leaves nothing to write once it is saved as a version', async () => {
		const server = draftServer();
		const { draft } = open();
		draft.set(typed('One'));
		await draft.settle();
		server.clear(); // what saving the version does
		await draft.finish('One');
		await pause();
		expect(server.calls).toEqual([`PUT ${URL}`]);
		draft.set(typed('Next'));
		await pause();
		expect(draft.conflict).toBe(false);
		expect(server.draft?.content).toBe('Next');
	});

	it('removes a stored draft that lagged behind the saved version', async () => {
		const server = draftServer(theirs);
		const { draft } = open({ stored: theirs });
		server.down = true;
		draft.set(typed('Longer'));
		await draft.settle();
		server.down = false;
		await draft.finish('Longer');
		expect(server.draft).toBeNull();
	});

	it('discards it, or says that it could not', async () => {
		const server = draftServer(theirs);
		const { draft } = open({ stored: theirs });
		server.down = true;
		await expect(draft.discard()).rejects.toThrow();
		server.down = false;
		await draft.discard();
		expect(server.draft).toBeNull();
	});
});
