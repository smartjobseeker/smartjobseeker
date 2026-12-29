import { createRawSnippet } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import SetupSteps from './SetupSteps.svelte';

const onSignIn = vi.fn();
const props = {
	blockers: [],
	signIn: 'now' as const,
	signInCopy: { title: 'Sign in to Acme Jobs to import jobs', detail: 'Why.' },
	platformName: 'Acme Jobs',
	signInOpened: false,
	isOpeningBrowser: false,
	onSignIn
};

describe('SetupSteps', () => {
	it('opens the sign-in page when asked', async () => {
		render(SetupSteps, { props });
		await fireEvent.click(screen.getByRole('button', { name: 'Sign in now' }));
		expect(onSignIn).toHaveBeenCalledOnce();
	});

	it('says under the button why the browser did not open', () => {
		const belowSignIn = createRawSnippet(() => ({ render: () => '<p>It is in use</p>' }));
		render(SetupSteps, { props: { ...props, belowSignIn } });
		const button = screen.getByRole('button', { name: 'Sign in now' });
		expect(button.nextElementSibling).toBe(screen.getByText('It is in use'));
	});

	it('puts connecting a device first, and names the sign-in as what follows', () => {
		const device = { key: 'device' as const, title: 'No browser device connected', detail: '' };
		render(SetupSteps, { props: { ...props, blockers: [device], signIn: 'after_device' } });
		expect(screen.getByRole('link', { name: 'Connect a device' })).toBeTruthy();
		expect(screen.getByText(/sign in to Acme Jobs here/)).toBeTruthy();
		expect(screen.queryByRole('button')).toBeNull();
	});

	it('sends a task set to an offline device to its device setting', async () => {
		const device = { key: 'device' as const, title: 'Home server is not connected', detail: '' };
		const onChooseDevice = vi.fn();
		render(SetupSteps, { props: { ...props, blockers: [device], signIn: null, onChooseDevice } });
		await fireEvent.click(screen.getByRole('button', { name: 'Choose another device' }));
		expect(onChooseDevice).toHaveBeenCalledOnce();
		expect(screen.queryByRole('link', { name: 'Connect a device' })).toBeNull();
	});

	it('lets a task without a device take one that is shared', async () => {
		const device = { key: 'device' as const, title: 'No browser device connected', detail: '' };
		const onChooseDevice = vi.fn();
		render(SetupSteps, {
			props: { ...props, blockers: [device], signIn: null, deviceSet: false, onChooseDevice }
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Choose a shared device' }));
		expect(onChooseDevice).toHaveBeenCalledOnce();
	});

	it('offers no button for a desktop app, whose browser it cannot open', () => {
		render(SetupSteps, { props: { ...props, desktopApp: true } });
		expect(screen.getByText('Why.')).toBeTruthy();
		expect(screen.queryByRole('button')).toBeNull();
	});

	it('shows nothing when nothing is left to do', () => {
		render(SetupSteps, { props: { ...props, signIn: null } });
		expect(screen.queryByText(/Sign in/)).toBeNull();
	});
});
