/**
 * The live view after the popup was closed. It used to come back on "Interactive"
 * with no connection, and choosing Interactive did nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import BrowserView from './BrowserView.svelte';

vi.mock('#lib/components/screen-stream.ts', () => ({ followScreen: () => () => {} }));
vi.mock('#lib/vnc/VncView.svelte', () => ({ default: () => {} }));

const props = {
	open: true,
	searchTask: { id: 7, sjsbrowser_api_key: 3 },
	preferredDevice: { apiKeyId: 3, apiKeyName: 'Laptop', isShared: false },
	isTunnelMode: true,
	localVncUrl: null,
	isDemo: false,
	isBlocked: false,
	currentRunId: null,
	runs: {},
	time: {},
	intervention: {}
} as never;

const fetched = vi.fn();
beforeEach(() => {
	fetched.mockReset();
	fetched.mockImplementation(async () => Response.json({ token: 't', apiKeyId: 3 }));
	vi.stubGlobal('fetch', fetched);
});
afterEach(() => vi.unstubAllGlobals());

describe('BrowserView', () => {
	it('connects again when it is opened a second time', async () => {
		const { component, rerender } = render(BrowserView, { props });
		component.setViewMode('vnc');
		await waitFor(() => expect(fetched).toHaveBeenCalledTimes(1));

		await rerender({ open: false });
		await rerender({ open: true });
		component.setViewMode('vnc');
		await waitFor(() => expect(fetched).toHaveBeenCalledTimes(2));
	});

	it('says what to do after signing in only when opened for that', async () => {
		const signIn = { site: 'Acme Jobs', onstart: vi.fn(), ondone: vi.fn() };
		const { rerender } = render(BrowserView, { props });
		expect(screen.queryByText(/Once you're signed in/)).toBeNull();

		await rerender({ signIn });
		expect(screen.getByText(/signed in to Acme Jobs/)).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: "I'm signed in, start import" }));
		expect(signIn.onstart).toHaveBeenCalledOnce();
		await fireEvent.click(screen.getByRole('button', { name: 'Just close' }));
		expect(signIn.ondone).toHaveBeenCalledOnce();
	});

	it('tries again when Interactive is chosen after it failed', async () => {
		fetched.mockImplementation(async () => Response.json({ message: 'No' }, { status: 502 }));
		const { component, findByText } = render(BrowserView, { props });
		component.setViewMode('vnc');
		await findByText('No');
		component.setViewMode('vnc');
		await waitFor(() => expect(fetched).toHaveBeenCalledTimes(2));
	});
});
