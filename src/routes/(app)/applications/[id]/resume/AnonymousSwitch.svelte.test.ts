import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

type Answer = (event: { result: object }) => Promise<void>;
let submit: () => Answer;
vi.mock('$app/forms', () => ({
	enhance: (_form: HTMLFormElement, callback: typeof submit) => {
		submit = callback;
		return { destroy: () => {} };
	},
	applyAction: async () => {}
}));
vi.mock('$app/navigation', () => ({ refreshAll: async () => {} }));

const { default: AnonymousSwitch } = await import('./AnonymousSwitch.svelte');

const submitted = vi.fn((e: Event) => e.preventDefault());
const box = () => screen.getByRole<HTMLInputElement>('checkbox');

function mount(anonymous: boolean, reprints = true) {
	const view = render(AnonymousSwitch, { anonymous, reprints });
	view.container.querySelector('form')?.addEventListener('submit', submitted);
	return view;
}

beforeEach(() => {
	submitted.mockClear();
});

describe('the anonymous switch', () => {
	test.each([
		[false, 'Make it anonymous'],
		[true, 'Put my name back']
	])('from %s, saves only once confirmed', async (anonymous, confirm) => {
		mount(anonymous);
		await fireEvent.click(box());
		expect(submitted).not.toHaveBeenCalled();
		// What the form then posts is the box, so it stays on what was asked for.
		expect(box().checked).toBe(!anonymous);
		await fireEvent.click(screen.getByRole('button', { name: confirm }));
		expect(submitted).toHaveBeenCalledOnce();
	});

	test('goes back when cancelled, or clicked again', async () => {
		mount(false);
		await fireEvent.click(box());
		await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(box().checked).toBe(false);

		await fireEvent.click(box());
		await fireEvent.click(box());
		expect(box().checked).toBe(false);
		expect(screen.queryByRole('button', { name: 'Make it anonymous' })).toBeNull();
		expect(submitted).not.toHaveBeenCalled();
	});

	test.each([false, true])('from %s, saves at once where no PDF is made again', async (was) => {
		const { rerender } = mount(was, false);
		await fireEvent.click(box());
		expect(submitted).toHaveBeenCalledOnce();
		expect(screen.queryByText(/PDF again/)).toBeNull();

		const answer = submit();
		await rerender({ anonymous: !was });
		await answer({ result: { type: 'success', status: 200 } });
		await vi.waitFor(() => expect(box().disabled).toBe(false));
		expect(box().checked).toBe(!was);
	});

	test('goes back and says so when it did not save', async () => {
		mount(false, false);
		await fireEvent.click(box());
		await submit()({ result: { type: 'error', error: { message: 'Failed to fetch' } } });
		expect((await screen.findByRole('alert')).textContent).toMatch(/couldn't be saved/);
		expect(box().checked).toBe(false);
	});
});
