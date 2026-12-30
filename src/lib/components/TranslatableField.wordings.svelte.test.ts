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
let versions: { id: number; name: string; application_id: number | null }[] = [];
let uses: { variant_id: number; version_id: number; from: number | null }[] = [];

async function given(
	list: FieldVariant[],
	more: {
		templates?: typeof templates;
		defaults?: typeof defaults;
		versions?: typeof versions;
		uses?: typeof uses;
	} = {}
) {
	stored = list;
	templates = more.templates ?? [];
	defaults = more.defaults ?? [];
	versions = more.versions ?? [];
	uses = more.uses ?? [];
	wordings.selected = {};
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
				return new Response(
					JSON.stringify({ variants: stored, templates, defaults, versions, uses }),
					{ status: 200 }
				);
			}
			if (url === '/api/field-variants/pick' || method === 'DELETE') {
				return new Response(JSON.stringify({ success: true }), { status: 200 });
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
		// The name is offered, not filled in: left alone, nothing made up is saved.
		expect(post?.body).toMatchObject({ label: '' });
		const name = screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
		expect(name.value).toBe('');
		expect(name.placeholder).toBe('Alternative 1');
		expect(wordingSwitch()?.selectedOptions[0]?.textContent?.trim()).toBe('Alternative 1');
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

	test('an emptied alternative is not saved, and Undo brings the text before a change back', async () => {
		await given([ALT]);
		vi.useFakeTimers();
		try {
			render(TranslatableField, { ...base, value: 'Engineer' });
			await fireEvent.change(wordingSwitch()!, { target: { value: '41' } });
			const box = screen.getByDisplayValue('Backend Engineer');
			const saved = () =>
				calls
					.filter((c) => c.method === 'PUT' && c.url === '/api/field-variants')
					.map((c) => c.body?.value);

			// One letter waiting to be saved, and then none.
			await fireEvent.input(box, { target: { value: 'B' } });
			await fireEvent.input(box, { target: { value: '' } });
			await vi.advanceTimersByTimeAsync(1000);
			expect(saved()).toEqual([]);
			expect(screen.getByText('Needs some text')).toBeTruthy();

			await fireEvent.input(box, { target: { value: 'Platform Engineer' } });
			await vi.advanceTimersByTimeAsync(1000);
			await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
			await vi.advanceTimersByTimeAsync(0);
			expect(saved()).toEqual(['Platform Engineer', 'Backend Engineer']);
			expect(screen.getByDisplayValue('Backend Engineer')).toBeTruthy();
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

		const el = await screen.findByPlaceholderText('Backend Engineer');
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
		expect(screen.queryByRole('group', { name: 'Default for template' })).toBeNull();
	});

	test('Used by lists the library versions, and ticking one picks the wording there', async () => {
		await given([ALT], {
			versions: [
				{ id: 20, name: 'Backend CV', application_id: null },
				{ id: 21, name: 'Agency CV', application_id: null },
				{ id: 30, name: 'For a job', application_id: 5 }
			],
			uses: [
				{ variant_id: 41, version_id: 20, from: null },
				{ variant_id: 41, version_id: 30, from: 20 }
			]
		});
		render(TranslatableField, { ...base, value: 'Engineer' });
		await fireEvent.change(wordingSwitch()!, { target: { value: '41' } });

		const usedBy = within(screen.getByRole('group', { name: 'Used by version' }));
		expect(usedBy.getByRole('button', { name: 'Backend CV' }).getAttribute('aria-pressed')).toBe(
			'true'
		);
		// A tailored version is counted, not offered.
		expect(usedBy.queryByRole('button', { name: 'For a job' })).toBeNull();
		expect(usedBy.getByText(/\+ 1 tailored CV$/)).toBeTruthy();

		const agency = usedBy.getByRole('button', { name: 'Agency CV' });
		expect(agency.getAttribute('aria-pressed')).toBe('false');
		await fireEvent.click(agency);
		await vi.waitFor(() =>
			expect(calls.find((c) => c.url === '/api/field-variants/pick')?.body).toEqual({
				versionId: 21,
				entity: 'profile',
				entityId: 7,
				field: 'title',
				variantId: 41
			})
		);
		expect(agency.getAttribute('aria-pressed')).toBe('true');
	});

	test('unticking a version gives it the field’s own text', async () => {
		await given([ALT], {
			versions: [{ id: 20, name: 'Backend CV', application_id: null }],
			uses: [{ variant_id: 41, version_id: 20, from: null }]
		});
		render(TranslatableField, { ...base, value: 'Engineer' });
		await fireEvent.change(wordingSwitch()!, { target: { value: '41' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Backend CV' }));
		await vi.waitFor(() =>
			expect(calls.find((c) => c.url === '/api/field-variants/pick')?.body).toMatchObject({
				versionId: 20,
				variantId: null
			})
		);
	});

	test('a wording can be deleted from the ⚙ menu', async () => {
		await given([ALT]);
		vi.stubGlobal('confirm', () => true);
		render(TranslatableField, { ...base, value: 'Engineer' });
		await vi.waitFor(() => expect(wordingSwitch()).toBeTruthy());
		const panel = await openSettings();
		await fireEvent.click(panel.getByRole('button', { name: 'Delete “Backend-leaning”' }));

		await vi.waitFor(() =>
			expect(calls.find((c) => c.method === 'DELETE')?.body).toEqual({ id: 41 })
		);
		await vi.waitFor(() => expect(wordingSwitch()).toBeNull());
	});
});
