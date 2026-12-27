import { describe, expect, test } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import type { DockerMethod } from '#lib/devices/docker-install.ts';
import DockerInstallText from './DockerInstallText.svelte';

describe('DockerInstallText', () => {
	test('a tab shows its own text, and the choice holds wherever else it is shown', async () => {
		const setup = $state({
			sjsBrowserUrl: 'wss://sjs.example/tunnel',
			desktopServer: null,
			deviceEnv: {},
			dockerMethod: 'compose' as DockerMethod,
			updateImage: false
		});
		const steps = render(DockerInstallText, { setup, deviceKey: 'placeholder' });
		const newKey = render(DockerInstallText, { setup, deviceKey: 'sjs_new' });

		await fireEvent.click(screen.getAllByRole('checkbox')[0]);
		expect(steps.container.querySelector('pre')?.textContent).toContain('docker.sock');
		expect(newKey.container.querySelector('pre')?.textContent).toContain('docker.sock');

		await fireEvent.click(screen.getAllByRole('tab', { name: 'TrueNAS' })[0]);

		expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
		for (const [view, key] of [
			[steps, 'placeholder'],
			[newKey, 'sjs_new']
		] as const) {
			const text = view.container.querySelector('pre')?.textContent;
			expect(text).toContain('pull_policy: always');
			expect(text).toContain(`SJS_API_TOKEN: "${key}"`);
			expect(
				within(view.container).getByRole('tab', { name: 'TrueNAS' }).getAttribute('aria-selected')
			).toBe('true');
		}
	});
});
