import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';

type Update = (options?: { reset?: boolean }) => Promise<void>;
type Submit = () => (result: { update: Update }) => Promise<void>;

/** What the page hands `enhance`, by the form it is on. */
const submits = new Map<HTMLFormElement, Submit>();
vi.mock('$app/forms', () => ({
	enhance: (form: HTMLFormElement, submit: Submit) => {
		submits.set(form, submit);
		return { destroy: () => {} };
	}
}));

const { default: ExportPage } = await import('./+page.svelte');

const data = {
	exports: [],
	keptExports: 5,
	contents: {
		mediaCount: 3,
		documentCount: 2,
		documentBytes: 2048,
		appliedJobCount: 4,
		keptJobCount: 1,
		allJobCount: 9,
		taskCount: 2,
		hasMatchConfig: true,
		matchCredits: 4
	},
	profileId: 1,
	profileName: 'Alex Example'
};

/** Sends the export form, and lets the page act on the answer as `enhance` would. */
async function exportOnce() {
	const form = screen
		.getByRole('button', { name: /^Export (Profile|Full Account) \(ZIP\)/ })
		.closest('form')!;
	const answered = submits.get(form)!();
	await answered({
		update: async ({ reset = true } = {}) => {
			if (reset) form.reset();
			// Svelte reads a reset form's fields a moment later.
			await new Promise((done) => setTimeout(done));
		}
	});
}

describe('the export page', () => {
	test('keeps what was chosen for the next export', async () => {
		render(ExportPage, { data, form: null } as unknown as ComponentProps<typeof ExportPage>);
		await fireEvent.click(screen.getByRole('button', { name: /Full Account/ }));
		await fireEvent.click(screen.getByRole('radio', { name: /Every job in your list/ }));

		await exportOnce();

		const ticked = (role: string, name: RegExp) =>
			screen.getByRole<HTMLInputElement>(role, { name }).checked;
		expect(ticked('checkbox', /Uploaded documents/)).toBe(true);
		expect(ticked('checkbox', /Search settings/)).toBe(true);
		expect(ticked('radio', /Every job in your list/)).toBe(true);
		expect(screen.getByText(/^Includes/).textContent).toContain('2 uploaded documents');
	});
});
