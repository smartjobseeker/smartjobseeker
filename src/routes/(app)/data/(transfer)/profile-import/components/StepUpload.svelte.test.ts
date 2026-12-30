import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import JSZip from 'jszip';

type Update = (options?: { reset?: boolean }) => Promise<void>;
type Answer = (answer: { result: { type: string }; update: Update }) => Promise<void>;
type Submit = (input: { formData: FormData; cancel: () => void }) => Answer | undefined;

/** What the form on screen hands `enhance`. */
let submit: Submit | undefined;
vi.mock('$app/forms', () => ({
	enhance: (_form: HTMLFormElement, handler: Submit) => {
		submit = handler;
		return { destroy: () => {} };
	}
}));
vi.mock('$app/state', () => ({ page: { data: {} } }));

const { default: StepUpload } = await import('./StepUpload.svelte');

function show(profileName: string | null = 'Ada') {
	const props = {
		isLoading: false,
		error: null,
		profileName,
		settingsSummary: null,
		onParsed: vi.fn(),
		onError: vi.fn(),
		onNewFile: vi.fn(),
		onLoadingChange: vi.fn()
	};
	render(StepUpload, props);
	return props;
}

async function choose(content: BlobPart, name: string) {
	const input = screen.getByLabelText('Choose a file to import');
	Object.defineProperty(input, 'files', { value: [new File([content], name)], configurable: true });
	await fireEvent.change(input);
}

const account = JSON.stringify({
	version: '2.0',
	scope: 'full',
	profile: { name: 'Ada', work_experiences: [{ name: 'Acme' }] },
	applications: [{}, {}],
	jobs: [{}]
});
async function archive() {
	const zip = new JSZip();
	zip.file('data.json', account);
	return zip.generateAsync({ type: 'arraybuffer' });
}
const settings = JSON.stringify({
	version: '1.0',
	scope: 'settings',
	search_tasks: [{}],
	match_config: {}
});

const radios = () => screen.queryAllByRole('radio').map((r) => (r as HTMLInputElement).value);

describe('choosing a file to import', () => {
	test('a CV asks nothing but to go on', async () => {
		show();
		await choose('x', 'cv.pdf');
		expect(await screen.findByRole('button', { name: 'Continue' })).toBeTruthy();
		expect(radios()).toEqual([]);
	});

	test('an archive asks where it goes, and sends the file there', async () => {
		show();
		await choose(await archive(), 'ada-full.zip');
		await screen.findByRole('button', { name: 'Import' });
		expect(radios()).toEqual(['new', 'add', 'overwrite']);

		const formData = new FormData();
		submit!({ formData, cancel: vi.fn() });
		expect(formData.get('importMode')).toBe('new');
		expect((formData.get('file') as File).name).toBe('ada-full.zip');
	});

	test('adding an export to a profile goes to the review, not to the server', async () => {
		const { onParsed } = show();
		await choose(await archive(), 'ada-full.zip');
		await fireEvent.click(await screen.findByRole('radio', { name: /Add to Ada/ }));
		const cancel = vi.fn();
		submit!({ formData: new FormData(), cancel });
		expect(cancel).toHaveBeenCalled();
		expect(onParsed.mock.calls[0][0].work[0].name).toBe('Acme');
	});

	// It has no pictures or documents, which a replace would lose.
	test('a JSON export cannot replace a profile', async () => {
		show();
		await choose(account, 'ada-full-data-only.json');
		await screen.findByRole('button', { name: 'Import' });
		expect(radios()).toEqual(['new', 'add']);
	});

	test('without a profile an export just imports, and a CV starts one', async () => {
		show(null);
		await choose(account, 'ada.json');
		await screen.findByRole('button', { name: 'Import' });
		expect(radios()).toEqual([]);
		await choose('x', 'cv.pdf');
		expect(await screen.findByRole('link', { name: /Create one from your CV/ })).toBeTruthy();
	});

	test('settings ask only about what the file has', async () => {
		show();
		await choose(settings, 'ada-settings.json');
		await screen.findByRole('button', { name: 'Import' });
		const boxes = screen.getAllByRole<HTMLInputElement>('checkbox');
		expect(boxes.map((b) => [b.name, b.checked])).toEqual([
			['applyMatchConfig', true],
			['replaceExistingTasks', false]
		]);
	});

	test('a settings file goes once imported, and stays when that failed', async () => {
		show();
		await choose(settings, 'ada-settings.json');
		await screen.findByRole('button', { name: 'Import' });
		const update = vi.fn(async () => {});

		await submit!({ formData: new FormData(), cancel: vi.fn() })!({
			result: { type: 'failure' },
			update
		});
		// A reset would untick what to apply.
		expect(update).toHaveBeenCalledWith({ reset: false });
		expect(screen.getByText('ada-settings.json')).toBeTruthy();

		await submit!({ formData: new FormData(), cancel: vi.fn() })!({
			result: { type: 'success' },
			update
		});
		await vi.waitFor(() => expect(screen.queryByText('ada-settings.json')).toBeNull());
	});

	test('anything else is named as such', async () => {
		show();
		await choose('x', 'photo.png');
		expect((await screen.findByRole('alert')).textContent).toContain("can't read this file");
	});
});
