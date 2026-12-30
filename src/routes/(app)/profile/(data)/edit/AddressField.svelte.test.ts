/** What is no web address stays in the box, is called that, and can be put back. */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { faGlobe } from '@fortawesome/free-solid-svg-icons';
import { beforeEach, expect, test, vi } from 'vitest';
import { savableAddress } from '../profile-card.ts';
import AddressField from './AddressField.svelte';

beforeEach(() => {
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response(JSON.stringify({ fields: [] })))
	);
});

const SAVED = 'https://github.com/alex';

function field(saved = SAVED) {
	render(AddressField, {
		profileId: 7,
		field: 'github_profile',
		label: 'GitHub',
		icon: faGlobe,
		placeholder: '',
		value: saved,
		saved
	});
	const input = screen.getByRole('textbox') as HTMLInputElement;
	const type = async (value: string) => {
		await fireEvent.input(input, { target: { value } });
	};
	return { input, type, leave: () => fireEvent.change(input) };
}

test('says so once it is left, and puts the saved one back', async () => {
	const { input, type, leave } = field();
	await type('`');
	expect(screen.queryByText(/isn't saved yet/)).toBeNull();
	await leave();
	expect(screen.getByText(/isn't saved yet/)).toBeTruthy();
	await fireEvent.click(screen.getByRole('button', { name: 'Put the saved one back' }));
	expect(input.value).toBe(SAVED);
	expect(screen.queryByText(/isn't saved yet/)).toBeNull();
});

test('puts https:// before a bare address', async () => {
	const { input, type, leave } = field();
	await type('github.com/alexm');
	await leave();
	expect(input.value).toBe('https://github.com/alexm');
});

test('offers nothing to put back when nothing is saved', async () => {
	const { type, leave } = field('');
	await type('alex');
	await leave();
	expect(screen.getByText(/isn't saved yet/)).toBeTruthy();
	expect(screen.queryByRole('button', { name: 'Put the saved one back' })).toBeNull();
});

test('an address or nothing may be saved, anything else not', () => {
	expect(['', '  ', SAVED, 'github.com/alex'].map(savableAddress)).toEqual(Array(4).fill(true));
	expect(['`', 'alex', 'javascript:alert(1)'].map(savableAddress)).toEqual(Array(3).fill(false));
});
