import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';

vi.mock('$app/state', () => ({
	page: { data: { user: { email: 'sam@example.com' } }, url: new URL('http://localhost/settings') }
}));
vi.mock('#lib/auth-client.ts', () => ({ authClient: {} }));

const { default: GeneralPage } = await import('./+page.svelte');

function show(timezone = 'Europe/Amsterdam', timeFormatRaw: string | null = null) {
	const data = {
		emailChange: null,
		emailChangeFailed: false,
		secondFactor: null,
		timezone,
		timeFormatRaw
	};
	render(GeneralPage, { data, form: null } as unknown as ComponentProps<typeof GeneralPage>);
}

test('says that the settings on General are for all profiles', () => {
	show();
	expect(screen.getByText('These settings apply to all your profiles.')).toBeTruthy();
});

describe('the time format', () => {
	const picked = () =>
		screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent?.trim());
	const moveTo = (timezone: string) =>
		fireEvent.change(screen.getByLabelText('Timezone'), { target: { value: timezone } });

	test.each([null, '24h'])('changes to the one of a new timezone (saved: %s)', async (saved) => {
		show('Europe/Amsterdam', saved);
		expect(picked()).toEqual(['24-hour']);
		await moveTo('America/New_York');
		expect(picked()).toEqual(['12-hour']);
	});

	test('stays when it was picked against the timezone', async () => {
		show('America/New_York');
		await fireEvent.click(screen.getByRole('button', { name: '24-hour' }));
		await moveTo('America/Los_Angeles');
		expect(picked()).toEqual(['24-hour']);
	});
});
