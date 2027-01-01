import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { WordingState } from '#lib/field-variants.ts';

// What reaches the action is the form's fields, asserted here; the answer is
// handed to the callback the way the framework does.
type Submitted = () => (event: { result: object }) => Promise<void>;
let submitted: Submitted;
vi.mock('$app/forms', () => ({
	enhance: (_form: HTMLFormElement, callback: Submitted) => {
		submitted = callback;
		return { destroy: () => {} };
	},
	applyAction: async () => {}
}));
vi.mock('$app/navigation', () => ({ refreshAll: async () => {} }));

const { default: JobWording } = await import('./JobWording.svelte');

/**
 * A text of one job's document, rewritten where it stands. The server side is
 * tested in tailor-version-db.test.ts (what a choice writes).
 */

function title(over: Partial<WordingState> = {}): WordingState {
	return {
		key: 'work_experience:9:position',
		entity: 'work_experience',
		entityId: 9,
		field: 'position',
		label: 'Position',
		context: 'Initech',
		multiline: false,
		rows: 3,
		own: 'Lead Engineer',
		options: [
			{
				id: 1,
				label: 'Gemeente',
				value: 'Senior Python Engineer',
				note: 'roles like Python',
				templates: []
			},
			{ id: 2, label: 'Tech Lead', value: 'Tech Lead', note: null, templates: [] }
		],
		pickedId: null,
		from: 'own',
		inheritedFrom: null,
		source: 'base',
		reason: null,
		templateDefaults: [],
		...over
	};
}

const submit = vi.fn();
let field: HTMLElement;
const onclose = vi.fn();

beforeEach(() => {
	submit.mockClear();
	onclose.mockClear();
	HTMLFormElement.prototype.requestSubmit = submit;
	document.body.innerHTML =
		'<div id="root"><h2 class="big" data-wording="x">Lead Engineer</h2></div>';
	field = document.querySelector('h2')!;
});

const mount = (wording: WordingState = title()) =>
	render(JobWording, {
		wording,
		field,
		root: document.getElementById('root')!,
		docType: 'resume',
		baseSlug: 'fullstack-python',
		locale: 'nl',
		onclose
	});
const text = () => screen.getByRole('textbox');
async function type(value: string) {
	text().textContent = value;
	await fireEvent.input(text());
}
const button = (name: RegExp | string) => screen.getByRole<HTMLButtonElement>('button', { name });
const posted = () => Object.fromEntries(new FormData(document.querySelector('form')!));

describe('JobWording', () => {
	test('is typed in where it stands, in a copy that leaves the page its own element', () => {
		const { unmount } = mount();
		expect(text().textContent).toBe('Lead Engineer');
		expect(text().className).toBe('big');
		expect(field.nextSibling).toBe(text());
		expect(field.style.display).toBe('none');
		expect(button('Use for this resume').disabled).toBe(true);

		unmount();
		expect(field.style.display).toBe('');
		expect(screen.queryByRole('textbox')).toBeNull();
	});

	test('is saved for this job when it is left', async () => {
		mount();
		await type('Python Tech Lead');
		await fireEvent.pointerDown(document.body);
		await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
		expect(posted()).toEqual({
			entity: 'work_experience',
			entity_id: '9',
			field: 'position',
			pick: 'new',
			text: 'Python Tech Lead',
			doc_type: 'resume',
			base_slug: 'fullstack-python',
			// What is typed is in the document's language.
			locale: 'nl'
		});
	});

	test('changes nothing on Escape, or when nothing was typed', async () => {
		mount();
		await fireEvent.pointerDown(document.body);
		expect(onclose).toHaveBeenCalledOnce();
		await type('Python Tech Lead');
		await fireEvent.keyDown(text(), { key: 'Escape' });
		expect(onclose).toHaveBeenCalledTimes(2);
		expect(submit).not.toHaveBeenCalled();
	});

	test('takes Enter as done in a title, and as a new line in a summary', async () => {
		const { unmount } = mount();
		await type('Python Tech Lead');
		await fireEvent.keyDown(text(), { key: 'Enter' });
		await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
		unmount();

		mount(title({ multiline: true }));
		await type('Python Tech Lead');
		await fireEvent.keyDown(text(), { key: 'Enter' });
		expect(submit).toHaveBeenCalledOnce();
	});

	test('goes back to the standard text, once this job says something else', async () => {
		const { unmount } = mount();
		expect(screen.queryByRole('button', { name: /Use default/ })).toBeNull();
		unmount();

		mount(title({ pickedId: 1, from: 'this' }));
		await fireEvent.click(button('Use default position'));
		await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
		expect(posted()).toMatchObject({ pick: 'own', text: '' });
	});

	test('asks before it drops the text of this job', async () => {
		const mine = { id: 3, label: 'Acme', value: 'Mine', note: null, templates: [], onlyHere: true };
		mount(title({ pickedId: 3, from: 'this', options: [mine] }));
		await fireEvent.click(button('Use default position'));
		expect(submit).not.toHaveBeenCalled();
		await fireEvent.click(button('Keep mine'));
		await fireEvent.click(button('Use default position'));
		await fireEvent.click(button('Delete and use default position'));
		await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
		expect(posted()).toMatchObject({ pick: 'own' });
	});

	test('offers the profile’s other wordings, and not the text of this job', async () => {
		mount(
			title({
				pickedId: 3,
				options: [
					...title().options,
					{ id: 3, label: 'Acme', value: 'Mine', note: null, templates: [], onlyHere: true }
				]
			})
		);
		await fireEvent.click(button('Other wordings (2)'));
		expect(screen.queryByText('Mine')).toBeNull();
		await fireEvent.click(button('Tech Lead'));
		await fireEvent.click(button('Delete and use the other'));
		await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
		expect(posted()).toMatchObject({ pick: '2' });
	});

	test('keeps what was typed when it could not be saved', async () => {
		mount();
		await type('Python Tech Lead');
		await submitted()({ result: { type: 'failure', data: { error: 'No.' } } });
		expect(screen.getByRole('alert').textContent).toBe('No.');
		expect(text().textContent).toBe('Python Tech Lead');
		expect(onclose).not.toHaveBeenCalled();
	});

	test('closes once it is saved', async () => {
		mount();
		await type('Python Tech Lead');
		await submitted()({ result: { type: 'success', status: 200 } });
		expect(onclose).toHaveBeenCalledOnce();
		expect(screen.queryByRole('alert')).toBeNull();
	});
});
