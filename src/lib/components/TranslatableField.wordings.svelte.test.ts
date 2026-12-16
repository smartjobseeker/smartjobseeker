/**
 * The wording switch every translatable field carries: the dropdown that
 * picks which wording the field edits, and the ⚙ menu's section that adds
 * one. What used to be WordedField, a widget only six fields had.
 */
import { describe, expect, test, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/svelte';
import TranslatableField from './TranslatableField.svelte';
import { translations } from '#lib/stores/translations.svelte.ts';
import { wordings } from '#lib/stores/wordings.svelte.ts';
import type { FieldVariant } from '#lib/field-variants.ts';

// The ⚙ panel keeps itself in view, which jsdom cannot measure.
vi.stubGlobal(
	'ResizeObserver',
	class {
		observe() {}
		unobserve() {}
		disconnect() {}
	}
);

const ALT: FieldVariant = {
	id: 41,
	entity: 'profile',
	entity_id: 7,
	field: 'title',
	label: 'Backend-leaning',
	value: 'Backend Engineer',
	note: 'platform roles'
};

type Call = { url: string; method: string; body: Record<string, unknown> | null };
let calls: Call[];
let stored: FieldVariant[];
let templates: { id: number; name: string }[] = [];
let defaults: { variant_id: number; template_id: number }[] = [];

async function given(
	list: FieldVariant[],
	more: { templates?: typeof templates; defaults?: typeof defaults } = {}
) {
	stored = list;
	templates = more.templates ?? [];
	defaults = more.defaults ?? [];
	wordings.selected = {};
	wordings.drafts = {};
	await wordings.reload();
}

beforeEach(async () => {
	calls = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init?: RequestInit) => {
			const method = init?.method ?? 'GET';
			const body = init?.body ? JSON.parse(String(init.body)) : null;
			calls.push({ url, method, body });
			if (url === '/api/field-variants' && method === 'GET') {
				return new Response(JSON.stringify({ variants: stored, templates, defaults }), {
					status: 200
				});
			}
			if (url === '/api/field-variants' && method === 'POST') {
				return new Response(
					JSON.stringify({ variant: { ...ALT, id: 99, label: body.label, value: body.value } }),
					{ status: 200 }
				);
			}
			return new Response(JSON.stringify({ translations: [], languages: ['en'] }), {
				status: 200
			});
		})
	);
	translations.values = {};
	translations.setActive('en');
	await given([]);
});

const base = {
	entity: 'profile' as const,
	id: 7,
	field: 'title',
	label: 'Professional Title'
};

const wordingSwitch = () =>
	screen.queryByRole('combobox', {
		name: 'Professional Title: wording'
	}) as HTMLSelectElement | null;

async function openSettings() {
	await fireEvent.click(screen.getByRole('button', { name: 'Languages and wordings' }));
	return within(screen.getByRole('dialog', { name: 'Languages and wordings' }));
}

describe('TranslatableField wordings', () => {
	test('with no alternatives there is no switch, and the ⚙ menu offers one', async () => {
		render(TranslatableField, { ...base, value: 'Engineer' });
		expect(wordingSwitch()).toBeNull();
		const panel = await openSettings();
		expect(panel.getByRole('button', { name: 'Add an alternative wording' })).toBeTruthy();
	});

	test('adding writes a copy of the field and shows it', async () => {
		render(TranslatableField, { ...base, value: 'Engineer' });
		const panel = await openSettings();
		await fireEvent.click(panel.getByRole('button', { name: 'Add an alternative wording' }));

		await vi.waitFor(() => expect(wordingSwitch()?.value).toBe('99'));
		const post = calls.find((c) => c.method === 'POST');
		expect(post?.body).toMatchObject({ field: 'title', value: 'Engineer', entityId: 7 });
		expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe(
			'Alternative 1'
		);
	});

	test('an alternative edits the alternative and saves it, leaving the field alone', async () => {
		await given([ALT]);
		vi.useFakeTimers();
		try {
			const props = $state({ ...base, value: 'Engineer' });
			render(TranslatableField, props);

			await fireEvent.change(wordingSwitch()!, { target: { value: '41' } });
			const box = screen.getByDisplayValue('Backend Engineer');
			await fireEvent.input(box, { target: { value: 'Senior Backend Engineer' } });
			await vi.advanceTimersByTimeAsync(1000);

			const put = calls.find((c) => c.method === 'PUT' && c.url === '/api/field-variants');
			expect(put?.body).toMatchObject({ id: 41, value: 'Senior Backend Engineer' });
			expect(props.value).toBe('Engineer');
		} finally {
			vi.useRealTimers();
		}
	});

	test('Default shows the field’s own text again', async () => {
		await given([ALT]);
		render(TranslatableField, { ...base, value: 'Engineer' });
		await fireEvent.change(wordingSwitch()!, { target: { value: '41' } });
		expect(screen.queryByDisplayValue('Engineer')).toBeNull();
		expect(screen.getByDisplayValue('platform roles')).toBeTruthy();

		await fireEvent.change(wordingSwitch()!, { target: { value: '' } });
		expect(screen.getByDisplayValue('Engineer')).toBeTruthy();
	});

	test('the translation tab of an alternative edits the alternative’s translation', async () => {
		await given([ALT]);
		render(TranslatableField, { ...base, value: 'Engineer' });
		await fireEvent.change(wordingSwitch()!, { target: { value: '41' } });
		translations.setActive('nl');

		const el = await screen.findByPlaceholderText('Translation…');
		await fireEvent.input(el, { target: { value: 'Backend-ontwikkelaar' } });
		expect(translations.get('profile_field_variant', 41, 'value', 'nl')).toBe(
			'Backend-ontwikkelaar'
		);
		expect(translations.get('profile', 7, 'title', 'nl')).toBe('');
	});

	test('a field that cannot have alternatives keeps the plain language menu', async () => {
		render(TranslatableField, { entity: 'reference', id: 3, field: 'text', value: 'Great hire.' });
		expect(screen.getByRole('button', { name: 'Choose languages' })).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Languages and wordings' })).toBeNull();
	});

	test('any other wordable field has the switch too, with nothing to wire up', async () => {
		await given([
			{ ...ALT, id: 50, entity: 'work_experience_achievement', entity_id: 12, field: 'description' }
		]);
		render(TranslatableField, {
			entity: 'work_experience_achievement',
			id: 12,
			field: 'description',
			label: 'Achievement',
			value: 'Cut build times'
		});
		await vi.waitFor(() =>
			expect(screen.getByRole('combobox', { name: 'Achievement: wording' })).toBeTruthy()
		);
	});

	test('an alternative can be made the default in a template, which takes it off the other', async () => {
		const other: FieldVariant = { ...ALT, id: 42, label: 'Short' };
		await given([ALT, other], {
			templates: [
				{ id: 5, name: 'One page' },
				{ id: 6, name: 'Classic' }
			],
			defaults: [{ variant_id: 42, template_id: 5 }]
		});
		render(TranslatableField, { ...base, value: 'Engineer' });
		await fireEvent.change(wordingSwitch()!, { target: { value: '41' } });

		const onePage = screen.getByRole('button', { name: 'One page' });
		expect(onePage.getAttribute('aria-pressed')).toBe('false');
		await fireEvent.click(onePage);

		await vi.waitFor(() =>
			expect(calls.find((c) => c.url === '/api/field-variants/templates')?.body).toEqual({
				id: 41,
				templateIds: [5]
			})
		);
		expect(onePage.getAttribute('aria-pressed')).toBe('true');
		// A template has one default per field.
		expect(wordings.templatesOf(42)).toEqual([]);
	});

	test('no templates, no chips', async () => {
		await given([ALT]);
		render(TranslatableField, { ...base, value: 'Engineer' });
		await fireEvent.change(wordingSwitch()!, { target: { value: '41' } });
		expect(screen.queryByRole('group', { name: 'Default in' })).toBeNull();
	});
});
