import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';

vi.mock('$app/state', () => ({
	page: { data: {}, url: new URL('http://localhost/jobs/import/notifications') }
}));

const { default: EmailPage } = await import('./+page.svelte');

function show(enabled: boolean, pay = { hideBelowAsk: false, tolerancePct: 0 }) {
	const data = {
		profileId: 1,
		emailDigest: {
			enabled,
			frequency_days: 1,
			min_score: 70,
			preferred_hour: 9,
			timezone: 'Europe/Amsterdam',
			last_sent_at: '2026-12-30T08:00:00Z',
			account_email: 'alex@example.com'
		},
		pay
	};
	render(EmailPage, { data } as unknown as ComponentProps<typeof EmailPage>);
	return screen.getByRole<HTMLInputElement>('checkbox', { name: /Top matches by email/ });
}

const weekly = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Every week' });

beforeEach(() =>
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response('{}'))
	)
);
afterEach(() => vi.unstubAllGlobals());

describe('the matches by email page', () => {
	test('stays on until turning it off is confirmed', async () => {
		const toggle = show(true);
		await fireEvent.click(toggle);
		expect(toggle.checked).toBe(true);

		await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(toggle.checked).toBe(true);

		await fireEvent.click(toggle);
		await fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
		expect(toggle.checked).toBe(false);
	});

	test('turns on without asking', async () => {
		const toggle = show(false);
		await fireEvent.click(toggle);
		expect(toggle.checked).toBe(true);
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	test('keeps the settings in sight while it is off, but not to change', async () => {
		const toggle = show(false);
		const controls = [
			weekly(),
			screen.getByRole('button', { name: 'Send now' }),
			screen.getByRole('combobox', { name: 'Time' })
		];
		const off = () => controls.map((el) => el.closest('fieldset')?.disabled);
		expect(off()).toEqual([true, true, true]);
		expect(screen.queryByText('Next email')).toBeNull();

		await fireEvent.click(toggle);
		expect(off()).toEqual([false, false, false]);
		expect(screen.queryByText('Next email')).not.toBeNull();
	});

	test('picks how often it comes', async () => {
		show(true);
		expect(weekly().getAttribute('aria-pressed')).toBe('false');
		await fireEvent.click(weekly());
		expect(weekly().getAttribute('aria-pressed')).toBe('true');
	});

	test('shows the timezone, to change in Account Settings', () => {
		show(true);
		expect(screen.getByText(/^Amsterdam \(GMT/)).toBeTruthy();
		expect(screen.queryByRole('combobox', { name: /timezone/i })).toBeNull();
		const links = screen.getAllByRole('link', { name: 'Account Settings' });
		expect(links.map((a) => a.getAttribute('href')?.split('#')[1])).toEqual([
			'account-email',
			'timezone'
		]);
	});

	test.each([
		[{ hideBelowAsk: false, tolerancePct: 10 }, 'Jobs paying below your ask', 'Included'],
		[{ hideBelowAsk: true, tolerancePct: 0 }, 'Jobs paying below your ask', 'Left out'],
		[
			{ hideBelowAsk: true, tolerancePct: 10 },
			'Jobs paying more than 10% below your ask',
			'Left out'
		]
	])('says what happens to low pay: %o', (pay, label, value) => {
		show(true, pay);
		expect(screen.getByRole('heading', { name: label })).toBeTruthy();
		expect(screen.getByText(value)).toBeTruthy();
	});
});
