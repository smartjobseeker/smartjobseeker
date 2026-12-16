import { describe, expect, test, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/svelte';
import WordedField from './WordedField.svelte';
import { translations } from '#lib/stores/translations.svelte.ts';
import type { FieldVariant } from '#lib/field-variants.ts';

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

beforeEach(() => {
	calls = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init?: RequestInit) => {
			const method = init?.method ?? 'GET';
			const body = init?.body ? JSON.parse(String(init.body)) : null;
			calls.push({ url, method, body });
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
});

const base = {
	entity: 'profile' as const,
	id: 7,
	field: 'title',
	label: 'Professional Title',
	onchange: () => {}
};

describe('WordedField', () => {
	test('with no alternatives it is a plain field with a link under it', () => {
		render(WordedField, { ...base, value: 'Engineer', variants: [] });
		expect(screen.queryByRole('tab', { name: 'Default' })).toBeNull();
		expect(screen.getByRole('button', { name: '+ Add an alternative wording' })).toBeTruthy();
	});

	test('adding writes a copy of the default and opens its tab', async () => {
		render(WordedField, { ...base, value: 'Engineer', variants: [] });
		await fireEvent.click(screen.getByRole('button', { name: '+ Add an alternative wording' }));

		await vi.waitFor(() =>
			expect(screen.getByRole('tab', { name: 'Alternative 1' }).getAttribute('aria-selected')).toBe(
				'true'
			)
		);
		const post = calls.find((c) => c.method === 'POST');
		expect(post?.body).toMatchObject({ field: 'title', value: 'Engineer', entityId: 7 });
		expect((screen.getByDisplayValue('Engineer') as HTMLInputElement).value).toBe('Engineer');
	});

	test('an alternative tab edits the alternative and saves it, leaving the default alone', async () => {
		vi.useFakeTimers();
		try {
			const props = $state({ ...base, value: 'Engineer', variants: [ALT] });
			render(WordedField, props);

			await fireEvent.click(screen.getByRole('tab', { name: 'Backend-leaning' }));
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

	test('the Default tab shows the profile’s own value again', async () => {
		render(WordedField, { ...base, value: 'Engineer', variants: [ALT] });
		await fireEvent.click(screen.getByRole('tab', { name: 'Backend-leaning' }));
		expect(screen.queryByDisplayValue('Engineer')).toBeNull();

		await fireEvent.click(screen.getByRole('tab', { name: 'Default' }));
		expect(screen.getByDisplayValue('Engineer')).toBeTruthy();
	});
});
