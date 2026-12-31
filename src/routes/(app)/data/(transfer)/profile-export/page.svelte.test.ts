import { afterEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';

type Update = (options?: { reset?: boolean }) => Promise<void>;
type Result = { type: string; data?: Record<string, unknown> };
type Submit = () => (answer: { result: Result; update: Update }) => Promise<void>;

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
		documentCount: 2,
		documentBytes: 2048,
		keptJobCount: 1,
		allJobCount: 9,
		taskCount: 2
	},
	profileId: 1,
	profileName: 'Alex Example'
};

const show = () =>
	render(ExportPage, { data, form: null } as unknown as ComponentProps<typeof ExportPage>);

const form = () => document.querySelector('form')!;
const sent = () => Object.fromEntries(new FormData(form()));

/** Sends the export form, and lets the page act on the answer as `enhance` would. */
async function exportOnce(result: Result) {
	const answered = submits.get(form())!();
	await answered({
		result,
		update: async ({ reset = true } = {}) => {
			if (reset) form().reset();
			// Svelte reads a reset form's fields a moment later.
			await new Promise((done) => setTimeout(done));
		}
	});
}

afterEach(() => vi.restoreAllMocks());

describe('the export page', () => {
	test('exports everything unless told otherwise', () => {
		show();
		expect(sent()).toMatchObject({
			scope: 'full',
			format: 'zip',
			includeDocuments: 'true',
			includeSettings: 'true',
			jobs: 'kept'
		});
	});

	test('downloads what it made, and nothing after a failure', async () => {
		const hrefs: string[] = [];
		vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
			this: HTMLAnchorElement
		) {
			hrefs.push(this.href);
		});
		show();
		await exportOnce({ type: 'failure', data: { error: 'no' } });
		expect(hrefs).toEqual([]);
		await exportOnce({ type: 'success', data: { exportId: 7 } });
		expect(hrefs).toEqual([expect.stringMatching(/\/data\/profile-export\/download\?id=7$/)]);
	});

	test('keeps what was chosen for the next export', async () => {
		show();
		await fireEvent.click(screen.getByRole('radio', { name: /Every job in your list/ }));
		await exportOnce({ type: 'success' });
		expect(sent()).toMatchObject({
			includeDocuments: 'true',
			includeSettings: 'true',
			jobs: 'all'
		});
		expect(
			screen.getByRole<HTMLInputElement>('checkbox', { name: /Uploaded documents/ }).checked
		).toBe(true);
	});

	test('search settings download on their own, without the parts left out', async () => {
		show();
		await fireEvent.click(screen.getByRole('radio', { name: /Only my search settings/ }));
		await fireEvent.click(screen.getByRole('checkbox', { name: /Salary/ }));
		expect(screen.getByRole('link', { name: 'Export' }).getAttribute('href')).toBe(
			'/data/settings-export/download?tasks=1&match=1&digest=1&salary=0&directives=1'
		);
	});
});
