/**
 * The place picker's text box has a name, from a label outside it or its own.
 */
import { describe, expect, test } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import PlacePicker from './PlacePicker.svelte';

describe('PlacePicker', () => {
	test('names its text box when it is given a label', () => {
		render(PlacePicker, { props: { multiple: true, label: 'Add a preferred location' } });
		expect(screen.getByRole('combobox', { name: 'Add a preferred location' })).toBeTruthy();
	});

	test('leaves the name to a label outside when it is given an id', () => {
		render(PlacePicker, { props: { id: 'where' } });
		expect(screen.getByRole('combobox').id).toBe('where');
		expect(screen.getByRole('combobox').getAttribute('aria-label')).toBeNull();
	});
});
