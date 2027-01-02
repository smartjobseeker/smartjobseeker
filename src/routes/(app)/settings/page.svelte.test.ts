import { expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';

vi.mock('$app/state', () => ({
	page: { data: { user: { email: 'sam@example.com' } }, url: new URL('http://localhost/settings') }
}));
vi.mock('#lib/auth-client.ts', () => ({ authClient: {} }));

const { default: GeneralPage } = await import('./+page.svelte');

test('says that the settings on General are for all profiles', () => {
	const data = {
		emailChange: null,
		emailChangeFailed: false,
		secondFactor: null,
		timezone: 'Europe/Amsterdam',
		timeFormatRaw: null
	};
	render(GeneralPage, { data, form: null } as unknown as ComponentProps<typeof GeneralPage>);
	expect(screen.getByText('These settings apply to all your profiles.')).toBeTruthy();
});
