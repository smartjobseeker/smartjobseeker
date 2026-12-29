import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { employedLines } from '#lib/salary/calculation.ts';
import { normalizeEmployed } from '#lib/salary/settings.ts';
import TakeHome from './TakeHome.svelte';

function open() {
	const onchange = vi.fn();
	const lines = employedLines(normalizeEmployed({ amount: 5000, taxPct: 32 }));
	const props = { takeHome: 40_000, onTop: [], lines, currency: 'EUR', onchange };
	const { container } = render(TakeHome, { props });
	for (const details of container.querySelectorAll('details')) details.open = true;
	return { onchange, tax: screen.getByLabelText<HTMLInputElement>(/tax/i) };
}

describe('TakeHome', () => {
	test.each([
		['320', 100],
		['-5', 0],
		['36.5', 36.5]
	])('counts %s as what the server stores', async (typed, counted) => {
		const { onchange, tax } = open();
		await fireEvent.input(tax, { target: { value: typed } });
		expect(onchange).toHaveBeenCalledExactlyOnceWith('taxPct', counted);
	});

	test('shows the number the sum runs on once the input is left', async () => {
		const { onchange, tax } = open();
		await fireEvent.input(tax, { target: { value: '' } });
		expect(onchange).not.toHaveBeenCalled();
		await fireEvent.blur(tax);
		expect(tax.value).toBe('32');
	});
});
