import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import type { SubmitFunction } from '$app/forms';
import EditableHeading from './EditableHeading.svelte';

type Result =
	{ type: 'success' } | { type: 'failure'; data?: { error?: string } } | { type: 'error' };

const { posted, server, refreshAll } = vi.hoisted(() => ({
	posted: [] as Record<string, string>[],
	server: { answer: (async () => ({ type: 'success' })) as () => Promise<unknown> },
	refreshAll: vi.fn(async () => {})
}));

vi.mock('$app/navigation', () => ({ refreshAll }));

// The round trip is the framework's. This one asks the page's handler first, as
// the real one does, and sends nothing when that cancels.
vi.mock('$app/forms', () => ({
	applyAction: async () => {},
	enhance: (form: HTMLFormElement, submit: (input: unknown) => unknown) => {
		const onSubmit = async (event: Event) => {
			event.preventDefault();
			const formData = new FormData(form);
			let cancelled = false;
			const after = await submit({ formData, cancel: () => (cancelled = true) });
			if (cancelled) return;
			posted.push(Object.fromEntries(formData) as Record<string, string>);
			const result = await server.answer();
			if (typeof after === 'function') await after({ result });
		};
		form.addEventListener('submit', onSubmit);
		return { destroy: () => form.removeEventListener('submit', onSubmit) };
	}
}));

const answers = (result: Result) => (server.answer = async () => result);

beforeEach(() => {
	posted.length = 0;
	refreshAll.mockClear();
	answers({ type: 'success' });
});

const question = {
	value: 'Why do you want to work here?',
	action: '?/saveQuestionText',
	name: 'question',
	label: 'Question',
	editLabel: 'Edit question',
	required: true,
	multiline: true
};
const letterName = {
	value: '',
	fallback: 'Cover letter',
	action: '?/rename',
	name: 'title',
	label: 'Name',
	editLabel: 'Rename'
};

const pencil = () => screen.getByRole('button', { name: /Edit question|Rename/ });
const field = () => screen.getByRole<HTMLTextAreaElement>('textbox');
const save = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Save' });
const closed = () => waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());

async function type(text: string) {
	await fireEvent.click(pencil());
	await fireEvent.input(field(), { target: { value: text } });
}

describe('EditableHeading', () => {
	test('is a heading until the pencil opens the field, focused on what is stored', async () => {
		render(EditableHeading, question);
		expect(screen.getByRole('heading').textContent).toBe(question.value);
		expect(screen.queryByRole('textbox')).toBeNull();

		await fireEvent.click(pencil());
		expect(screen.queryByRole('heading')).toBeNull();
		expect(field().value).toBe(question.value);
		expect(document.activeElement).toBe(field());
	});

	test('saves, refreshes the page and goes back to the heading', async () => {
		render(EditableHeading, question);
		await type('Why us?');
		await fireEvent.click(save());

		await closed();
		expect(posted).toEqual([{ question: 'Why us?' }]);
		expect(refreshAll).toHaveBeenCalled();
		expect(document.activeElement).toBe(pencil());
	});

	test('Ctrl+Enter saves a text of several lines', async () => {
		render(EditableHeading, question);
		await type('Why us?');
		await fireEvent.keyDown(field(), { key: 'Enter' });
		expect(posted).toEqual([]);

		await fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true });
		await closed();
		expect(posted).toEqual([{ question: 'Why us?' }]);
	});

	test('Escape drops the change, and keeps the key from the assistant panel', async () => {
		render(EditableHeading, question);
		await type('Something else');
		// False: the default was prevented, which is what the panel looks at.
		expect(await fireEvent.keyDown(field(), { key: 'Escape' })).toBe(false);

		await closed();
		expect(posted).toEqual([]);
		await fireEvent.click(pencil());
		expect(field().value).toBe(question.value);
	});

	test('a refused save says why and keeps what was typed', async () => {
		answers({ type: 'failure', data: { error: 'A name can be at most 255 characters' } });
		render(EditableHeading, letterName);
		await type('A long name');
		await fireEvent.click(save());

		expect((await screen.findByRole('alert')).textContent).toBe(
			'A name can be at most 255 characters'
		);
		expect(field().value).toBe('A long name');
		await waitFor(() => expect(save().disabled).toBe(false));
	});

	test('so does one that never reached the server', async () => {
		answers({ type: 'error' });
		render(EditableHeading, question);
		await type('Why us?');
		await fireEvent.click(save());

		expect((await screen.findByRole('alert')).textContent).toContain("couldn't be saved");
		expect(field().value).toBe('Why us?');
	});

	test('new data from the server leaves what is being typed alone', async () => {
		const { rerender } = render(EditableHeading, question);
		await type('Why us, half typed');
		await rerender({ value: 'Renamed elsewhere' });
		expect(field().value).toBe('Why us, half typed');
	});

	test('a required text cannot be saved empty', async () => {
		render(EditableHeading, question);
		await type('  ');
		expect(save().disabled).toBe(true);
		await fireEvent.keyDown(field(), { key: 'Enter', metaKey: true });
		expect(posted).toEqual([]);
	});

	test('a name is optional: without one the heading is the type, and it can be cleared', async () => {
		const { rerender } = render(EditableHeading, letterName);
		expect(screen.getByRole('heading').textContent).toBe('Cover letter');

		await rerender({ value: 'Short version' });
		expect(screen.getByRole('heading').textContent).toBe('Short version');
		await type('');
		await fireEvent.click(save());
		await closed();
		expect(posted).toEqual([{ title: '' }]);
	});

	test('saving it unchanged sends nothing, and makes no letter', async () => {
		const beforeSave = vi.fn();
		render(EditableHeading, { ...letterName, beforeSave });
		await fireEvent.click(pencil());
		await fireEvent.click(save());

		await closed();
		expect(beforeSave).not.toHaveBeenCalled();
		expect(posted).toEqual([]);
	});

	test('stays open when the step before the save cancels it', async () => {
		const beforeSave: SubmitFunction = ({ cancel }) => cancel();
		render(EditableHeading, { ...letterName, beforeSave });
		await type('Short version');
		await fireEvent.click(save());

		await waitFor(() => expect(save().disabled).toBe(false));
		expect(posted).toEqual([]);
		expect(field().value).toBe('Short version');
	});
});
