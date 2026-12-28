import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import BrowserSection from './BrowserSection.svelte';

const devices = [{ apiKeyId: 5, apiKeyName: 'Home server', connected: true, shared: true }];

const section = (fields: { browserProvider: string | null; isTunnelMode: boolean }) =>
	render(BrowserSection, {
		props: {
			fields: { ...fields, sjsBrowserApiKey: null, browserConfigField: { status: 'idle' } },
			localBrowserAllowed: false,
			devices,
			desktopConnected: false,
			preferredDevice: null
		} as never
	});

describe('BrowserSection', () => {
	it('lists the devices for a task that names no browser and runs on one', () => {
		section({ browserProvider: null, isTunnelMode: true });
		expect(screen.getByRole('combobox', { name: 'Device' })).toBeTruthy();
		expect(screen.queryByText("Uses the server's default browser.")).toBeNull();
	});

	it('lists none for a task that runs on the server', () => {
		section({ browserProvider: null, isTunnelMode: false });
		expect(screen.queryByRole('combobox')).toBeNull();
	});
});
