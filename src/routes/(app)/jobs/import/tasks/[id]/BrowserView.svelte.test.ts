/** One browser view: pictures, and the live view in their place where there is one. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import BrowserView from './BrowserView.svelte';

const stream = vi.hoisted(() => ({ picture: (_src: string) => {} }));
vi.mock('#lib/components/screen-stream.ts', () => ({
	followScreen: (_id: number, _steer: boolean, onFrame: (src: string) => void) => {
		stream.picture = onFrame;
		return () => {};
	}
}));
vi.mock('#lib/vnc/VncView.svelte', () => ({ default: () => {} }));

const props = {
	open: true,
	searchTask: { id: 7, sjsbrowser_api_key: 3 },
	preferredDevice: { apiKeyId: 3, apiKeyName: 'Laptop', isShared: false },
	isTunnelMode: true,
	localVncUrl: null,
	isDemo: false,
	isBlocked: false,
	runUnderWay: true,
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
		component.openLive();
		await waitFor(() => expect(fetched).toHaveBeenCalledTimes(1));

		await rerender({ open: false });
		await rerender({ open: true });
		component.openLive();
		await waitFor(() => expect(fetched).toHaveBeenCalledTimes(2));
	});

	it('asks whether to start the import too, only when opened to sign in', async () => {
		const signIn = { site: 'Acme Jobs', ondone: vi.fn() };
		const { rerender } = render(BrowserView, { props });
		expect(screen.queryByRole('button', { name: "I'm signed in" })).toBeNull();

		await rerender({ signIn });
		expect(screen.getByText(/Sign in to Acme Jobs/)).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: "I'm signed in" }));
		expect(signIn.ondone).toHaveBeenLastCalledWith(true);

		await fireEvent.click(screen.getByRole('checkbox', { name: 'Start import' }));
		await fireEvent.click(screen.getByRole('button', { name: "I'm signed in" }));
		expect(signIn.ondone).toHaveBeenLastCalledWith(false);
	});

	const asked = () => fetched.mock.calls.map(([, init]) => JSON.parse(init.body));

	it('joins the browser of an import by itself, and never opens one', async () => {
		render(BrowserView, { props });
		expect(fetched).not.toHaveBeenCalled();
		stream.picture('data:,');
		await waitFor(() => expect(asked()).toEqual([{ taskId: 7, watch: true }]));
	});

	it.each([
		['a demo', { isDemo: true }],
		[
			'the desktop app',
			{ preferredDevice: { apiKeyId: 3, apiKeyName: 'Mac', isShared: false, desktop: true } }
		]
	])('keeps to pictures for %s', async (_who, over) => {
		render(BrowserView, { props: { ...(props as object), ...over } as never });
		stream.picture('data:,');
		await screen.findByAltText('Browser screenshot');
		expect(fetched).not.toHaveBeenCalled();
	});

	it('is only watched until the user takes control or the import needs them', async () => {
		const { rerender } = render(BrowserView, { props });
		stream.picture('data:,');
		await fireEvent.click(await screen.findByRole('button', { name: 'Take control' }));
		screen.getByRole('application');
		await fireEvent.click(screen.getByRole('button', { name: 'Just watch' }));
		expect(screen.queryByRole('application')).toBeNull();

		await rerender({ isBlocked: true });
		screen.getByRole('application');
		await rerender({ isBlocked: false });
		expect(screen.queryByRole('application')).toBeNull();
	});

	it('says why a browser could not be opened, and tries again', async () => {
		fetched.mockImplementation(async () => Response.json({ message: 'No' }, { status: 502 }));
		const { component, findByText } = render(BrowserView, { props });
		component.openLive();
		await findByText('No');
		await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
		await waitFor(() => expect(fetched).toHaveBeenCalledTimes(2));
	});
});
