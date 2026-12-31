import { describe, expect, test, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import TranslatableField from './TranslatableField.svelte';
import { translations } from '#lib/stores/translations.svelte.ts';
import { hasFailedSaves, hasPendingSaves } from './auto-save.svelte.ts';

// The store debounce-saves and lazily loads overlays; neither is under test.
beforeEach(() => {
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response(JSON.stringify({ translations: [] }), { status: 200 }))
	);
	translations.values = {};
	translations.setActive('en');
});

const FIELD = { entity: 'profile', id: 7, field: 'summary', multiline: true } as const;

describe('TranslatableField multiline', () => {
	test('the base field keeps its two-way binding through AutoGrowTextarea', async () => {
		// AutoGrowTextarea owns the element and binds `value` itself, so the
		// parent form's binding now travels one component deeper than it did
		// when this was a plain <textarea>.
		const props = $state({ ...FIELD, value: 'Base text' });
		render(TranslatableField, props);

		const el = screen.getByRole('textbox') as HTMLTextAreaElement;
		expect(el.value).toBe('Base text');

		await fireEvent.input(el, { target: { value: 'Edited base' } });
		expect(props.value).toBe('Edited base');
	});

	test('a translation typed into the field reaches the store and stays on screen', async () => {
		// The translation branch is controlled — `value` in, `oninput` out —
		// while AutoGrowTextarea binds the same prop internally. If those two
		// fought, the character you typed would be reverted on the next render.
		translations.setActive('nl');
		render(TranslatableField, { ...FIELD, value: 'Base text' });

		const el = screen.getByPlaceholderText('Base text') as HTMLTextAreaElement;
		await fireEvent.input(el, { target: { value: 'Nederlandse tekst' } });

		expect(translations.get('profile', 7, 'summary')).toBe('Nederlandse tekst');
		expect(el.value).toBe('Nederlandse tekst');
	});

	test('an AI translation shows up in the field, and Undo puts the old one back', async () => {
		translations.values = { 'profile:7:summary:nl': 'Zelf geschreven' };
		translations.setActive('nl');
		const saved: string[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string, init?: RequestInit) => {
				if (init?.method === 'PUT') saved.push(JSON.parse(String(init.body)).value);
				return Response.json(
					url === '/api/translations/auto'
						? { translations: [{ value: 'Automatisch vertaald' }] }
						: {}
				);
			})
		);
		vi.stubGlobal('confirm', () => true);
		render(TranslatableField, { ...FIELD, value: 'Base text' });

		const el = screen.getByPlaceholderText('Base text') as HTMLTextAreaElement;
		await fireEvent.click(screen.getByRole('button', { name: 'Auto-translate' }));
		await vi.waitFor(() => expect(el.value).toBe('Automatisch vertaald'));

		await fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
		await vi.waitFor(() => expect(saved).toEqual(['Automatisch vertaald', 'Zelf geschreven']));
		expect(el.value).toBe('Zelf geschreven');
	});

	test('what is typed goes out when the field leaves the page, and its Undo goes with it', async () => {
		translations.setActive('nl');
		const { unmount } = render(TranslatableField, { ...FIELD, value: 'Base text' });
		await fireEvent.input(screen.getByPlaceholderText('Base text'), { target: { value: 'Weg' } });
		unmount();

		const put = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'PUT');
		expect(JSON.parse(String(put?.[1]?.body))).toMatchObject({ value: 'Weg', locale: 'nl' });
		expect(translations.get('profile', 7, 'summary')).toBe('Weg');
		await vi.waitFor(() => expect(translations.saveOf('profile', 7, 'summary')).toBeUndefined());
		expect(translations.get('profile', 7, 'summary')).toBe('Weg');
	});

	test('one refused after the field left is not shown as saved, and holds up no other page', async () => {
		translations.setActive('nl');
		const ok = vi.mocked(fetch);
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_url: string, init?: RequestInit) =>
				init?.method === 'PUT'
					? new Response('{}', { status: 500 })
					: Response.json({ translations: [] })
			)
		);
		const { unmount } = render(TranslatableField, { ...FIELD, value: 'Base text' });
		await fireEvent.input(screen.getByPlaceholderText('Base text'), { target: { value: 'Weg' } });
		unmount();
		// On its way: closing the tab now would lose it.
		expect(hasPendingSaves()).toBe(true);
		await vi.waitFor(() =>
			expect(translations.saveOf('profile', 7, 'summary')?.status).toBe('error')
		);
		expect([hasPendingSaves(), hasFailedSaves()]).toEqual([false, false]);

		// Back on the page, with what was typed and a Retry, and it counts again.
		vi.stubGlobal('fetch', ok);
		render(TranslatableField, { ...FIELD, value: 'Base text' });
		expect(screen.getByPlaceholderText<HTMLTextAreaElement>('Base text').value).toBe('Weg');
		expect(hasFailedSaves()).toBe(true);
		await fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
		await vi.waitFor(() => expect(hasPendingSaves()).toBe(false));
	});

	test('a translation keeps the English box’s place, with the English to translate from', async () => {
		// Every field switches language at once, so a block added above each
		// box pushed a long page down by hundreds of pixels on every switch.
		// The English is the empty box's placeholder, and floats over the bar
		// while you type, taking no room.
		translations.setActive('nl');
		const { container } = render(TranslatableField, { ...FIELD, value: 'Base text' });

		expect(screen.getAllByRole('textbox')).toHaveLength(1);
		expect(container.querySelector('[data-translation-source]')).toBeNull();
		expect(screen.queryByText('Auto-translate')).toBeNull();
		expect(screen.getByRole('button', { name: 'Auto-translate' })).toBeTruthy();

		await fireEvent.focusIn(screen.getByPlaceholderText('Base text'));
		const source = container.querySelector('[data-translation-source]');
		expect(source?.textContent).toContain('Base text');
		expect(source?.className).toContain('absolute');
	});

	test('says why the AI translated nothing', async () => {
		translations.setActive('nl');
		render(TranslatableField, { ...FIELD, value: 'Base text' });
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json({ message: 'Too many requests.' }, { status: 429 }))
		);

		await fireEvent.click(screen.getByRole('button', { name: 'Auto-translate' }));
		expect((await screen.findByRole('alert')).textContent).toBe('Too many requests.');
	});

	test('growth is capped so a long value cannot run off the form', () => {
		render(TranslatableField, { ...FIELD, value: 'Base text', rows: 5, maxRows: 9 });
		const el = screen.getByRole('textbox') as HTMLTextAreaElement;
		expect(el.rows).toBe(5);
		expect(el.style.resize).toBe('none');
	});
});

describe('TranslatableField label', () => {
	test('names the text box, in one line and in many', () => {
		render(TranslatableField, {
			...FIELD,
			field: 'location',
			value: 'Remote',
			multiline: false,
			label: 'Location'
		});
		expect(screen.getByRole('textbox', { name: 'Location' })).toBeTruthy();
	});

	test('names the box a translation is typed into', () => {
		translations.setActive('nl');
		render(TranslatableField, { ...FIELD, value: 'Base text', label: 'Summary' });
		expect(screen.getByRole('textbox', { name: 'Summary' })).toBeTruthy();
	});
});
