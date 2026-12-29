import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import TextsPage from './+page.svelte';

/**
 * A question goes to the bottom of the list while its add form is at the top,
 * so the page has to take the applicant to it.
 */

const { answer } = vi.hoisted(() => ({
	answer: { data: {} as Record<string, unknown>, update: async () => {} }
}));

// The round trip is the framework's; this answers success with `answer`, so the
// page's own handler runs. `update` is where the reloaded list arrives.
vi.mock('$app/forms', () => ({
	enhance: (form: HTMLFormElement, submit?: () => unknown) => {
		const onSubmit = async (event: Event) => {
			event.preventDefault();
			const after = submit?.();
			if (typeof after === 'function') {
				await after({
					result: { type: 'success', data: answer.data },
					update: () => answer.update()
				});
			}
		};
		form.addEventListener('submit', onSubmit);
		return { destroy: () => form.removeEventListener('submit', onSubmit) };
	}
}));

const day = (d: number) => new Date(Date.UTC(2026, 8, d));
const question = (id: number, added: number) => ({
	id,
	question: `Question ${id}`,
	answer: null,
	sort: null,
	date_created: day(added),
	date_updated: null,
	question_versions: []
});
const letter = (id: number, added: number) => ({
	id,
	letter_type: 'cover_letter',
	title: `Letter ${id}`,
	content: null,
	sort: null,
	date_created: day(added),
	date_updated: null,
	letter_versions: []
});

// The page's own `PageData` carries the whole layout tree; it reads this.
const props = (questions: unknown[]) => ({
	data: {
		application: {
			id: 16,
			application_letters: [letter(1, 1), letter(2, 20)],
			application_questions: questions
		}
	} as never,
	form: null
});

const scrolledTo: string[] = [];

beforeEach(() => {
	scrolledTo.length = 0;
	// jsdom lays nothing out, so it has neither of these.
	Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
		scrolledTo.push(this.id);
	});
	window.matchMedia = vi.fn().mockReturnValue({ matches: false });
});

async function addQuestion(rerender: (p: ReturnType<typeof props>) => Promise<void>) {
	answer.data = { questionId: 3 };
	answer.update = () => rerender(props([question(1, 5), question(2, 6), question(3, 25)]));
	await fireEvent.click(screen.getByRole('button', { name: 'Add' }));
	await fireEvent.click(screen.getByRole('button', { name: 'Application Question' }));
	await fireEvent.submit(document.querySelector('form[action="?/createQuestion"]')!);
}

describe('application texts page', () => {
	test('lists letters newest first, then questions as they were added', () => {
		render(TextsPage, { props: props([question(2, 6), question(1, 5)]) });
		const titles = screen
			.getAllByRole('heading', { level: 3 })
			.map((h) => h.textContent?.trim() ?? '');
		expect(titles.map((t) => t.match(/(Letter|Question) \d/)?.[0])).toEqual([
			'Letter 2',
			'Letter 1',
			'Question 1',
			'Question 2'
		]);
	});

	test('scrolls to a question that was just added and marks it', async () => {
		const { rerender } = render(TextsPage, { props: props([question(1, 5), question(2, 6)]) });
		await addQuestion(rerender);
		await waitFor(() => expect(scrolledTo).toEqual(['question-3']));
		expect(document.getElementById('question-3')?.className).toContain('ring-2');
		expect(document.getElementById('question-2')?.className).not.toContain('ring-2');
	});

	test('leaves the Letters tab, which would hide the new question', async () => {
		const { rerender } = render(TextsPage, { props: props([question(1, 5), question(2, 6)]) });
		await fireEvent.click(screen.getByRole('button', { name: /Letters/ }));
		expect(document.getElementById('question-1')).toBeNull();
		await addQuestion(rerender);
		await waitFor(() => expect(scrolledTo).toEqual(['question-3']));
	});

	describe('reordering', () => {
		const texts = () => props([question(1, 5), question(2, 6)]);
		const titles = () =>
			screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent?.trim());
		const reorder = () => fireEvent.click(screen.getByRole('button', { name: 'Reorder' }));

		test('keeps the same cards, with a grip and no links', async () => {
			render(TextsPage, { props: texts() });
			const before = titles();
			await reorder();
			expect(titles()).toEqual(before);
			expect(screen.getAllByLabelText('Drag to reorder')).toHaveLength(4);
			expect(screen.queryByRole('link', { name: /Question 1/ })).toBeNull();
		});

		test('puts Cancel and Save order in place of Add, and Cancel goes back', async () => {
			render(TextsPage, { props: texts() });
			await reorder();
			expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
			expect(screen.getAllByRole('button', { name: /^(Cancel|Save order)$/ })).toHaveLength(2);
			await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
			expect(screen.queryByLabelText('Drag to reorder')).toBeNull();
			expect(screen.getByRole('button', { name: 'Add' })).toBeTruthy();
		});

		test('Save order posts the texts in the order shown, and leaves the mode', async () => {
			const post = vi.fn().mockResolvedValue(new Response());
			vi.stubGlobal('fetch', post);
			try {
				render(TextsPage, { props: texts() });
				await reorder();
				await fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
				await waitFor(() => expect(screen.queryByLabelText('Drag to reorder')).toBeNull());
				const [url, init] = post.mock.calls[0];
				expect(url).toBe('?/reorder');
				expect(JSON.parse(init.body.get('order'))).toEqual([
					'letter:2',
					'letter:1',
					'question:1',
					'question:2'
				]);
			} finally {
				vi.unstubAllGlobals();
			}
		});
	});
});
