import { expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';

vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
vi.mock('#lib/auth-client.ts', () => ({ authClient: {} }));

const { default: TwoStepSignIn } = await import('./TwoStepSignIn.svelte');

const show = (enabled: boolean) =>
	render(TwoStepSignIn, {
		enabled,
		viewedByAdmin: false,
		holdsRights: false,
		rightsWithheld: false
	});

test('off, it says what turning it on does', () => {
	show(false);
	expect(screen.getByText(/^Protect your account/)).toBeTruthy();
	expect(screen.getByRole('button', { name: 'Turn on' })).toBeTruthy();
});

test('on, it says how signing in goes now', () => {
	show(true);
	expect(screen.getByText(/^After your password/)).toBeTruthy();
	expect(screen.queryByText(/^Protect your account/)).toBeNull();
	expect(screen.getByRole('button', { name: 'Turn off' })).toBeTruthy();
});
