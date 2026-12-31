import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, expect, test } from 'vitest';
import AvoidWorkField from './AvoidWorkField.svelte';

afterEach(cleanup);

const field = () => screen.queryByRole<HTMLInputElement>('textbox');
const chips = () =>
	screen
		.queryAllByRole('button', { name: /^Remove / })
		.map((b) => b.getAttribute('aria-label')!.slice('Remove '.length));

async function type(value: string, key = 'Enter') {
	await fireEvent.input(field()!, { target: { value } });
	await fireEvent.keyDown(field()!, { key });
}

test('Enter makes a chip, a repeat makes none, and a chip can go', async () => {
	render(AvoidWorkField, { kinds: [] });
	await type('Defence');
	await type(' defence ');
	await type('Sales, Law');
	expect(chips()).toEqual(['Defence', 'Sales', 'Law']);
	expect(field()!.value).toBe('');

	await fireEvent.click(screen.getByRole('button', { name: 'Remove Sales' }));
	expect(chips()).toEqual(['Defence', 'Law']);
});

test('what was typed is kept when the field is left', async () => {
	render(AvoidWorkField, { kinds: [] });
	await fireEvent.input(field()!, { target: { value: 'Defence' } });
	await fireEvent.blur(field()!);
	expect(chips()).toEqual(['Defence']);
});

test('examples are offered while the list is empty', async () => {
	render(AvoidWorkField, { kinds: [] });
	await fireEvent.click(screen.getByRole('button', { name: 'Defence' }));
	expect(chips()).toEqual(['Defence']);
	expect(screen.queryByRole('button', { name: 'Sales' })).toBeNull();
});

test('there is no field left to type in once the list is full', () => {
	render(AvoidWorkField, { kinds: Array.from({ length: 10 }, (_, i) => `Kind ${i}`) });
	expect(field()).toBeNull();
});
