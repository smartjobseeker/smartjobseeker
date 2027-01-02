import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const askAssistant = vi.fn();
const openAssistant = vi.fn();
const applied = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('$app/forms', () => ({ deserialize: JSON.parse, applyAction: applied }));
vi.mock('$app/navigation', () => ({ refreshAll: vi.fn(async () => {}) }));
vi.mock('./agent-chat-state.svelte', () => ({
	askAssistant: (...a: unknown[]) => askAssistant(...a),
	openAssistant: () => openAssistant()
}));

import { refreshAll } from '$app/navigation';
import { refreshAfterSave, textEditor } from './text-editor';

describe('textEditor with the assistant', () => {
	beforeEach(() => vi.clearAllMocks());

	/** A new letter, made as 12, with the page on `then` by the time it is there. */
	function newLetter(then: number) {
		let id = 0;
		const onDraft = vi.fn();
		const steps = textEditor({
			api: 'letters',
			id: () => id,
			page: String,
			noun: () => 'cover letter',
			aiChatId: () => null,
			ensureExists: async () => {
				id = then;
				return 12;
			},
			onDraft
		}).steps(true);
		return { steps: steps as Required<typeof steps>, onDraft };
	}

	it('asks about the letter it just made', async () => {
		const { steps, onDraft } = newLetter(12);
		await steps.onAskAssistant('draft');
		expect(askAssistant).toHaveBeenCalledTimes(1);
		expect(onDraft).toHaveBeenCalledTimes(1);
	});

	it.each([0, 9])('asks nothing on the page the user went to instead (%i)', async (then) => {
		const { steps, onDraft } = newLetter(then);
		await steps.onAskAssistant('draft');
		await steps.onOpenAssistant();
		expect(askAssistant).not.toHaveBeenCalled();
		expect(openAssistant).not.toHaveBeenCalled();
		expect(onDraft).not.toHaveBeenCalled();
	});
});

describe('textEditor removing versions', () => {
	beforeEach(() => vi.clearAllMocks());
	afterEach(() => vi.unstubAllGlobals());

	const steps = textEditor({
		api: 'posts',
		id: () => 3,
		page: (id) => `/posts/${id}`,
		noun: () => 'post',
		aiChatId: () => 1
	}).steps(false);
	function answer(status: number, body: unknown) {
		const fetched = vi.fn(async (_url: string, _init: { body: FormData | string }) =>
			Response.json(body, { status })
		);
		vi.stubGlobal('fetch', fetched);
		return () => fetched.mock.calls[0][1].body;
	}
	const fields = (body: FormData | string) => Object.fromEntries(body as FormData);

	it('says what the page showed', async () => {
		let sent = answer(200, { type: 'success' });
		await steps.onDelete(5, 'turn', 8);
		expect(fields(sent())).toEqual({ versionId: '5', scope: 'turn', lastShownId: '8' });

		sent = answer(200, { type: 'success' });
		await steps.onSaveVersion('New.', { deleteAfterVersionId: 5, lastShownId: 8 });
		expect(fields(sent())).toMatchObject({ deleteAfterVersionId: '5', lastShownId: '8' });

		sent = answer(200, { success: true });
		await steps.onSendFollowup('Shorter.', {
			updateContent: true,
			replaceVersionId: 5,
			lastShownId: 8
		});
		expect(JSON.parse(sent() as string)).toMatchObject({ replaceVersionId: 5, lastShownId: 8 });
	});

	it('shows what it missed when it is refused for that, and says why', async () => {
		answer(200, { type: 'failure', status: 409, data: { error: 'A newer version.' } });
		await expect(steps.onDelete(5, 'turn', 8)).rejects.toThrow('A newer version.');
		expect(refreshAll).toHaveBeenCalledTimes(1);

		answer(409, { message: 'A newer version.' });
		const again = { updateContent: true, replaceVersionId: 5, lastShownId: 8 };
		await expect(steps.onSendFollowup('Shorter.', again)).rejects.toThrow('A newer version.');
		expect(refreshAll).toHaveBeenCalledTimes(2);

		answer(422, { success: false, message: 'The AI is busy.' });
		await expect(steps.onSendFollowup('Shorter.', again)).rejects.toThrow('The AI is busy.');
		expect(refreshAll).toHaveBeenCalledTimes(2);
	});
});

describe('refreshAfterSave', () => {
	it('shows what was saved, and leaves the fields and the focus as they are', async () => {
		const result = { status: 200, data: { saved: 'details' }, location: '/profile/posts/5' };
		await refreshAfterSave()({ result: { type: 'success', ...result } });
		expect(refreshAll).toHaveBeenCalledTimes(1);
		// SvelteKit moves the focus to the top of the page for a `success`.
		expect(applied).toHaveBeenCalledExactlyOnceWith({ type: 'failure', ...result });
	});
});
