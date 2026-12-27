/** The live view says why the server ended it, which noVNC itself does not pass on. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { VIEW_EXPIRED, VIEW_TAKEN_BACK } from './close-codes';

class FakeSocket extends EventTarget {
	static last: FakeSocket;
	constructor(readonly url: string) {
		super();
		FakeSocket.last = this;
	}
}

const clients = vi.hoisted(
	() => [] as (EventTarget & { socket: unknown; clipboardPasteFrom: ReturnType<typeof vi.fn> })[]
);
vi.mock('@novnc/novnc', () => ({
	default: class extends EventTarget {
		constructor(
			_target: HTMLElement,
			readonly socket: unknown
		) {
			super();
			clients.push(this);
		}
		disconnect() {}
		focus() {}
		clipboardPasteFrom = vi.fn();
		sendKey = vi.fn();
	}
}));

import VncView from './VncView.svelte';

beforeEach(() => {
	clients.length = 0;
	vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => vi.unstubAllGlobals());

it.each([
	[VIEW_TAKEN_BACK, 'The owner of this device took the browser back.'],
	[1006, 'The connection to the browser was lost.']
])('tells what close code %i means', async (code, text) => {
	render(VncView, { props: { url: 'ws://device/view', password: 'x' } });
	await waitFor(() => expect(clients).toHaveLength(1));
	expect(clients[0].socket).toBe(FakeSocket.last);
	FakeSocket.last.dispatchEvent(Object.assign(new Event('close'), { code }));
	clients[0].dispatchEvent(new CustomEvent('disconnect', { detail: { clean: false } }));
	await screen.findByText(text);
});

it('asks for a new view by itself when this one was open as long as one may be', async () => {
	const onreconnect = vi.fn();
	render(VncView, { props: { url: 'ws://device/view', password: 'x', onreconnect } });
	await waitFor(() => expect(clients).toHaveLength(1));
	FakeSocket.last.dispatchEvent(Object.assign(new Event('close'), { code: VIEW_EXPIRED }));
	clients[0].dispatchEvent(new CustomEvent('disconnect', { detail: { clean: true } }));
	expect(onreconnect).toHaveBeenCalledOnce();
	expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull();
});

it('offers Paste above the picture once connected, and sends the clipboard', async () => {
	vi.stubGlobal('navigator', { clipboard: { readText: async () => 'code 123' } });
	render(VncView, { props: { url: 'ws://device/view', password: 'x', title: 'The view' } });
	await waitFor(() => expect(clients).toHaveLength(1));
	expect(screen.queryByRole('button', { name: 'Paste' })).toBeNull();

	clients[0].dispatchEvent(new Event('connect'));
	const paste = await screen.findByRole('button', { name: 'Paste' });
	const picture = screen.getByRole('application', { name: 'The view' });
	expect(paste.compareDocumentPosition(picture)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
	// Beside the picture's box, not in it, where it would cover the remote browser.
	expect(picture.parentElement?.contains(paste)).toBe(false);

	await fireEvent.click(paste);
	await waitFor(() => expect(clients[0].clipboardPasteFrom).toHaveBeenCalledWith('code 123'));
});
