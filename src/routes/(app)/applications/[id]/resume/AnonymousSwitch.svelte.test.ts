import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

vi.mock('$app/forms', () => ({ enhance: () => ({ destroy: () => {} }) }));

const { default: AnonymousSwitch } = await import('./AnonymousSwitch.svelte');

const submitted = vi.fn((e: Event) => e.preventDefault());
const box = () => screen.getByRole<HTMLInputElement>('checkbox');

function mount(anonymous: boolean) {
	const { container } = render(AnonymousSwitch, { anonymous });
	container.querySelector('form')?.addEventListener('submit', submitted);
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
});
