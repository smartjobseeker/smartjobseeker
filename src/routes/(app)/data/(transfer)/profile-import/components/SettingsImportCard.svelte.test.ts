import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

type Update = (options?: { reset?: boolean }) => Promise<void>;
type Submit = () => (answer: { result: { type: string }; update: Update }) => Promise<void>;

/** What the card hands `enhance`. */
let submit: Submit | undefined;
vi.mock('$app/forms', () => ({
	enhance: (_form: HTMLFormElement, handler: Submit) => {
		submit = handler;
		return { destroy: () => {} };
	}
}));

const { default: SettingsImportCard } = await import('./SettingsImportCard.svelte');

const ticked = (name: RegExp) => screen.getByRole<HTMLInputElement>('checkbox', { name }).checked;

async function chooseFile() {
	const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
	const file = new File(['{}'], 'settings.json', { type: 'application/json' });
	Object.defineProperty(input, 'files', { value: [file], configurable: true });
	await fireEvent.change(input);
}

/** Sends the form, and lets the card act on the answer as `enhance` would. */
async function importOnce(type: 'success' | 'failure') {
	const form = screen.getByRole('button', { name: /Import settings/ }).closest('form')!;
	await submit!()({
		result: { type },
		update: async ({ reset = true } = {}) => {
			if (reset) form.reset();
			// Svelte reads a reset form's fields a moment later.
			await new Promise((done) => setTimeout(done));
		}
	});
}

describe('the settings import card', () => {
	test('keeps what to apply for the next file, but not replacing tasks', async () => {
		render(SettingsImportCard, { form: null });
		await chooseFile();
		await fireEvent.click(screen.getByRole('checkbox', { name: /Replace existing import tasks/ }));
		await fireEvent.click(screen.getByRole('checkbox', { name: /salary settings/ }));

		await importOnce('success');

		expect(ticked(/match config/)).toBe(true);
		expect(ticked(/email digest/)).toBe(true);
		expect(ticked(/directives/)).toBe(true);
		expect(ticked(/salary settings/)).toBe(false);
		expect(ticked(/Replace existing import tasks/)).toBe(false);
		// The file is gone, so a second click does not import it twice.
		expect(screen.getByText('Choose settings.json')).toBeTruthy();
		expect(
			screen.getByRole<HTMLButtonElement>('button', { name: /Import settings/ }).disabled
		).toBe(true);
	});

	test('keeps everything, the file included, when the import failed', async () => {
		render(SettingsImportCard, { form: null });
		await chooseFile();
		await fireEvent.click(screen.getByRole('checkbox', { name: /Replace existing import tasks/ }));

		await importOnce('failure');

		expect(ticked(/Replace existing import tasks/)).toBe(true);
		expect(ticked(/match config/)).toBe(true);
		expect(screen.getByText('settings.json')).toBeTruthy();
	});
});
