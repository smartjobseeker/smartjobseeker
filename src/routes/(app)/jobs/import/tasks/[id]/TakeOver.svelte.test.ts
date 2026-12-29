import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import TakeOver from './TakeOver.svelte';
import { takeOverOffer } from './take-over';

const onfree = vi.fn();
const onrefused = vi.fn();
const ask = vi.fn();
const send = vi.fn();

function press(takeOver: 'browser' | 'import') {
	render(TakeOver, {
		props: {
			offer: { apiKeyId: 12, takeOver, ...(takeOver === 'import' && { runId: 70 }) },
			onfree,
			onrefused
		}
	});
	return fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
}

beforeEach(() => {
	for (const mock of [onfree, onrefused, ask, send]) mock.mockReset();
	ask.mockReturnValue(true);
	send.mockResolvedValue(Response.json({ ok: true }));
	vi.stubGlobal('confirm', ask);
	vi.stubGlobal('fetch', send);
});
afterEach(() => vi.unstubAllGlobals());

describe('TakeOver', () => {
	it('says that it stops an import, and goes on once the browser is free', async () => {
		await press('import');
		expect(ask.mock.calls[0][0]).toContain("stops the other person's import");
		expect(send.mock.calls[0][0]).toBe('/api/tunnel/take-over/12');
		expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({
			takeOver: 'import',
			runId: 70
		});
		await waitFor(() => expect(onfree).toHaveBeenCalledOnce());
	});

	it('says so when it is an import of their own', async () => {
		const offer = takeOverOffer({ apiKeyId: 12, takeOver: 'import', runId: 70, own: true })!;
		render(TakeOver, { props: { offer, onfree, onrefused } });
		await fireEvent.click(screen.getByRole('button', { name: 'Stop it and open' }));
		expect(ask.mock.calls[0][0]).toContain('Stop your other import');
		await waitFor(() => expect(onfree).toHaveBeenCalledOnce());
	});

	it('does nothing without a yes', async () => {
		ask.mockReturnValue(false);
		await press('browser');
		expect(send).not.toHaveBeenCalled();
	});

	it('passes on why not, with what can be ended by now', async () => {
		const body = { message: 'An import runs', takeOver: 'import', runId: 71, apiKeyId: 12 };
		send.mockResolvedValue(Response.json(body, { status: 409 }));
		await press('browser');
		await waitFor(() =>
			expect(onrefused).toHaveBeenCalledWith('An import runs', {
				apiKeyId: 12,
				takeOver: 'import',
				runId: 71
			})
		);
		expect(onfree).not.toHaveBeenCalled();
	});

	it('is offered only when the server says so', () => {
		expect(takeOverOffer({ message: 'In use' })).toBeNull();
		expect(takeOverOffer({ apiKeyId: 12, takeOver: 'other' })).toBeNull();
		expect(takeOverOffer({ apiKeyId: 12, takeOver: 'import' })).toBeNull();
		expect(takeOverOffer(null)).toBeNull();
	});
});
