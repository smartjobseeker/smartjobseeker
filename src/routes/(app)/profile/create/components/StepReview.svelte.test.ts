/**
 * Creating a profile: the name message waits for a try. Shown from the start,
 * it read as an error on a form nobody had touched yet. A try without a name
 * takes the cursor to Full Name, which a CV's long review leaves far above.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import StepReview from './StepReview.svelte';

const { posted } = vi.hoisted(() => ({ posted: [] as Record<string, string>[] }));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

// The round trip is the framework's. This one asks the page's handler first, as
// the real one does, and sends nothing when that cancels.
vi.mock('$app/forms', () => ({
	enhance: (form: HTMLFormElement, submit: (input: unknown) => unknown) => {
		const onSubmit = async (event: Event) => {
			event.preventDefault();
			const formData = new FormData(form);
			let cancelled = false;
			await submit({ formData, cancel: () => (cancelled = true) });
			if (!cancelled) posted.push(Object.fromEntries(formData) as Record<string, string>);
		};
		form.addEventListener('submit', onSubmit);
		return { destroy: () => form.removeEventListener('submit', onSubmit) };
	}
}));

beforeEach(() => {
	posted.length = 0;
	vi.stubGlobal(
		'ResizeObserver',
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		}
	);
});

function open(name: string, source: 'manual' | 'upload' = 'manual') {
	return render(StepReview, {
		parsedData: { basics: { name } },
		fileId: null,
		fileName: null,
		source,
		isLoading: false,
		error: null,
		onBack: () => {},
		onLoadingChange: () => {}
	});
}

const createButton = () => screen.getByRole('button', { name: /Create Profile/ });

describe('StepReview, by hand', () => {
	test('says nothing about the name before a try', () => {
		open('');
		expect(screen.queryByText('Please enter a name to continue.')).toBeNull();
		expect((createButton() as HTMLButtonElement).disabled).toBe(false);
	});

	test('a try without a name shows the message and sends nothing', async () => {
		open('');
		await fireEvent.click(createButton());
		expect((await screen.findByRole('alert')).textContent).toContain(
			'Please enter a name to continue.'
		);
		expect(posted).toHaveLength(0);
	});

	test('a try with a name sends the profile', async () => {
		open('Sam Rivera');
		await fireEvent.click(createButton());
		await vi.waitFor(() => expect(posted).toHaveLength(1));
		expect(JSON.parse(posted[0].data).basics.name).toBe('Sam Rivera');
		expect(screen.queryByRole('alert')).toBeNull();
	});
});

describe('StepReview, from a CV', () => {
	test('a try without a name opens Basic Information and puts the cursor in Full Name', async () => {
		open('', 'upload');
		await fireEvent.click(screen.getByRole('button', { name: /Basic Information/ }));
		expect(screen.queryByLabelText(/Full Name/)).toBeNull();

		await fireEvent.click(createButton());
		await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/Full Name/)));
		expect(posted).toHaveLength(0);
	});
});
