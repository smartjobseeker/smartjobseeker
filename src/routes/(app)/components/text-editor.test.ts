import { beforeEach, describe, expect, it, vi } from 'vitest';

const askAssistant = vi.fn();
const openAssistant = vi.fn();
vi.mock('$app/forms', () => ({ deserialize: JSON.parse }));
vi.mock('$app/navigation', () => ({ refreshAll: vi.fn(async () => {}) }));
vi.mock('./agent-chat-state.svelte', () => ({
	askAssistant: (...a: unknown[]) => askAssistant(...a),
	openAssistant: () => openAssistant()
}));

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
			conversation: () => [],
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

describe('refreshAfterSave', () => {
	it('leaves the fields as they are, which a reset would empty', async () => {
		const update = vi.fn(async () => {});
		await refreshAfterSave()({ update });
		expect(update).toHaveBeenCalledWith({ reset: false });
	});
});
