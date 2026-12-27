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
			updateCode: true,
			updateImage: false
		});
		const steps = render(DockerInstallText, { setup, deviceKey: 'placeholder' });
		const newKey = render(DockerInstallText, { setup, deviceKey: 'sjs_new' });

		await fireEvent.click(screen.getAllByRole('checkbox', { name: /update Chrome/ })[0]);
		expect(steps.container.querySelector('pre')?.textContent).toContain('docker.sock');
		expect(newKey.container.querySelector('pre')?.textContent).toContain('docker.sock');

		// On until turned off, and off in both places at once.
		const code = screen.getAllByRole<HTMLInputElement>('checkbox', { name: /SJS code/ });
		expect(code.map((box) => box.checked)).toEqual([true, true]);
		await fireEvent.click(code[1]);
		expect(steps.container.querySelector('pre')?.textContent).toContain('SJS_BROWSER_CHANNEL');

		await fireEvent.click(screen.getAllByRole('tab', { name: 'TrueNAS' })[0]);

		expect(screen.queryAllByRole('checkbox', { name: /update Chrome/ })).toHaveLength(0);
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
