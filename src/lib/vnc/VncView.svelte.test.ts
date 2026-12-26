/** The live view says why the server ended it, which noVNC itself does not pass on. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import { VIEW_TAKEN_BACK } from './close-codes';

class FakeSocket extends EventTarget {
	static last: FakeSocket;
	constructor(readonly url: string) {
		super();
		FakeSocket.last = this;
	}
}

const clients = vi.hoisted(() => [] as (EventTarget & { socket: unknown })[]);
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
