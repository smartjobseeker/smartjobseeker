import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { draftServer } from '#lib/texts/__tests__/draft-server.ts';
import type { StoredDraft } from '#lib/texts/draft-types.ts';
import StarEditor from './StarEditor.svelte';

vi.mock('$app/navigation', () => ({ refreshAll: async () => {} }));
afterEach(() => vi.unstubAllGlobals());

const story = {
	id: 3,
	situation: 'The queue jammed.',
	task: null,
	action: null,
	result: null,
	reflection: null
};
const stored: StoredDraft = {
	content: '## Situation\nThe queue jammed.\n\n## Action\nI replaced it.',
	baseVersionId: null,
	revision: 'stored'
};
const field = (name: RegExp) => screen.getByLabelText<HTMLTextAreaElement>(name);

function open(draft: StoredDraft | null) {
	const server = draftServer(draft);
	const onSave = vi.fn(async () => {});
	const view = render(StarEditor, { story, draft, assistantWrites: true, onSave });
	return { server, onSave, ...view };
}

describe('StarEditor', () => {
	it('opens with what was typed and not saved, and saves it as the story', async () => {
		const { onSave } = open(stored);
		expect(field(/Action/).value).toBe('I replaced it.');
		await fireEvent.click(screen.getByRole('button', { name: 'Save story' }));
		expect(onSave).toHaveBeenCalledWith(stored.content);
	});

	it('stores what is typed', async () => {
		const { server } = open(null);
		await fireEvent.input(field(/Action/), { target: { value: 'I replaced it.' } });
		await waitFor(() => expect(server.draft?.content).toBe(stored.content), { timeout: 2000 });
	});

	it('goes back to the stored story when the draft is discarded', async () => {
		const { server } = open(stored);
		await fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
		await fireEvent.click(screen.getAllByRole('button', { name: 'Discard' }).at(-1)!);
		await waitFor(() => expect(field(/Action/).value).toBe(''));
		expect(server.draft).toBeNull();
	});

	it('follows a field the server changed, and keeps the edit in another', async () => {
		const { rerender } = open(stored);
		await rerender({ story: { ...story, result: 'No more pages at night.' } });
		expect(field(/Result/).value).toBe('No more pages at night.');
		expect(field(/Action/).value).toBe('I replaced it.');
	});

	it('asks before a version takes the place of what is typed', async () => {
		const { component } = open(stored);
		const cancelled = component.mayReplace();
		await fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
		expect(await cancelled).toBe(false);

		const agreed = component.mayReplace();
		await fireEvent.click(await screen.findByRole('button', { name: 'Use this version' }));
		expect(await agreed).toBe(true);
	});

	it('does not ask when nothing is typed', async () => {
		expect(await open(null).component.mayReplace()).toBe(true);
	});

	it('asks as well when what is typed is no draft yet', async () => {
		const { component } = open(null);
		await fireEvent.input(field(/Situation/), { target: { value: '' } });
		const answer = component.mayReplace();
		await fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
		expect(await answer).toBe(false);
	});

	it('leaves nothing typed beside a version that is used', async () => {
		const { component, rerender } = open(stored);
		await rerender({ story: { ...story, result: 'No more pages at night.' } });
		component.replaced();
		await waitFor(() => expect(field(/Action/).value).toBe(''));
		expect(field(/Result/).value).toBe('No more pages at night.');
	});
});
