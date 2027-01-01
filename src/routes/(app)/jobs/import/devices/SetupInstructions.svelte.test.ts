import { expect, test } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { PageData } from './$types';
import type { DeviceSetup } from './device-setup.svelte';
import SetupInstructions from './SetupInstructions.svelte';

test('the desktop app connects by signing in, and a container by a device key', async () => {
	const setup = $state<DeviceSetup>({
		sjsBrowserUrl: 'wss://sjs.example/tunnel',
		desktopServer: null,
		deviceEnv: {},
		dockerMethod: 'compose',
		updateCode: true,
		updateImage: false
	});
	const data = {
		setupExpanded: true,
		desktopDownloads: new Promise(() => {})
	} as unknown as PageData;
	const { container } = render(SetupInstructions, { data, setup });

	expect(container.textContent).toContain('Sign in from the app');
	expect(container.textContent).toContain('wss://sjs.example/tunnel');
	expect(container.textContent).toContain('Allow this computer');
	expect(container.textContent).not.toContain('device key');

	await fireEvent.click(screen.getByRole('button', { name: 'Docker' }));

	expect(container.textContent).toContain('Create a device key below');
	expect(container.textContent).not.toContain('Sign in from the app');
});
