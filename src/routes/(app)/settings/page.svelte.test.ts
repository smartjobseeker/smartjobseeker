import { expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';

vi.mock('$app/state', () => ({
	page: { data: { user: { email: 'sam@example.com' } }, url: new URL('http://localhost/settings') }
}));
vi.mock('#lib/auth-client.ts', () => ({ authClient: {} }));

const { default: GeneralPage } = await import('./+page.svelte');

function show(timezone: string) {
	const data = {
		emailChange: null,
		emailChangeFailed: false,
		secondFactor: null,
		timezone,
		timeFormatRaw: null
	};
	render(GeneralPage, { data, form: null } as unknown as ComponentProps<typeof GeneralPage>);
}

test('says that the settings on General are for all profiles', () => {
	show('Europe/Amsterdam');
	expect(screen.getByText('These settings apply to all your profiles.')).toBeTruthy();
});

test.each([
	['Europe/Amsterdam', '24-hour'],
	['America/New_York', '12-hour']
])('says which time format the timezone gives: %s', (timezone, format) => {
	show(timezone);
	expect(screen.getByRole('button', { name: `Timezone default (${format})` })).toBeTruthy();
});
