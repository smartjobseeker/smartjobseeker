import { expect, test } from 'vitest';
import { render } from '@testing-library/svelte';
// The library's name on purpose: that it leads here is half of what is tested.
import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
import { faCheck, faCircleNotch } from '@fortawesome/free-solid-svg-icons';

const svg = (container: HTMLElement) => container.querySelector('svg')!;

test('follows its icon, its spin and its class', async () => {
	const { container, rerender } = render(FontAwesomeIcon, { icon: faCheck, class: 'h-3' });
	expect(svg(container).dataset.icon).toBe('check');
	const before = container.querySelector('path')?.getAttribute('d');

	await rerender({ icon: faCircleNotch, spin: true, class: 'h-3 rotate-180' });
	expect(svg(container).dataset.icon).toBe('circle-notch');
	expect(container.querySelector('path')?.getAttribute('d')).not.toBe(before);
	expect([...svg(container).classList]).toEqual(
		expect.arrayContaining(['svg-inline--fa', 'fa-circle-notch', 'fa-spin', 'rotate-180'])
	);
});

test('is decoration unless it has a title', () => {
	const plain = render(FontAwesomeIcon, { icon: faCheck });
	expect(svg(plain.container).getAttribute('aria-hidden')).toBe('true');
	const titled = render(FontAwesomeIcon, { icon: faCheck, title: 'Done' });
	expect(svg(titled.container).hasAttribute('aria-hidden')).toBe(false);
	expect(titled.container.querySelector('title')?.textContent).toBe('Done');
});
