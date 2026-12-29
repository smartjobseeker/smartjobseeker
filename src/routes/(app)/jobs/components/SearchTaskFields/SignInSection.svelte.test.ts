import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import SignInSection from './SignInSection.svelte';

const site = {
	name: 'Example Board',
	login_page_url: 'https://jobs.example.com/login',
	sign_in_first: true
};
const props = {
	searchTask: { platform_id: 7, job_platform: site },
	signInState: null,
	canEditSignInPage: false,
	onSignIn: null,
	signingIn: false,
	desktopApp: false,
	deviceMissing: false,
	verificationEmailAddress: null
};

describe('SignInSection', () => {
	test('asks for no account, and offers to sign in in the browser', async () => {
		const onSignIn = vi.fn();
		const { container } = render(SignInSection, { ...props, onSignIn });
		expect(container.querySelector('input, select')).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
		expect(onSignIn).toHaveBeenCalledOnce();
	});

	test('offers the same on a site that shows its jobs to anyone', () => {
		const searchTask = { platform_id: 7, job_platform: { ...site, sign_in_first: false } };
		render(SignInSection, { ...props, searchTask, onSignIn: () => {} });
		expect(screen.getByText(/shows its jobs to anyone/)).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
	});

	test('says where to sign in when this page cannot open the browser', async () => {
		const { rerender } = render(SignInSection, { ...props, desktopApp: true });
		expect(screen.getByText(/in the desktop app/)).toBeTruthy();
		await rerender({ deviceMissing: true });
		expect(screen.getByText(/Connect a device/)).toBeTruthy();
		expect(screen.queryByRole('button')).toBeNull();
	});

	test('shows the forwarding address only when it is given one', async () => {
		const { rerender } = render(SignInSection, props);
		expect(screen.queryByText('Emailed codes')).toBeNull();
		await rerender({ verificationEmailAddress: 'verify-1@example.com' });
		expect(screen.getByText('verify-1@example.com')).toBeTruthy();
	});

	test('shows the sign-in page’s address only to who may change it', async () => {
		const { rerender } = render(SignInSection, props);
		expect(screen.queryByText(site.login_page_url)).toBeNull();
		await rerender({ canEditSignInPage: true });
		expect(screen.getByText(site.login_page_url)).toBeTruthy();
	});
});
