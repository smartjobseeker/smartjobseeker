import { afterEach, describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import StartAdded from '../StartAdded.svelte';

afterEach(() => vi.unstubAllGlobals());

const show = (ready: number[]) =>
	render(StartAdded, {
		tasks: [{ id: 1 }, { id: 2 }, { id: 3 }],
		isReady: (task: { id: number }) => ready.includes(task.id),
		onDone: () => {}
	});
const start = () => fireEvent.click(screen.getByRole('button', { name: /^Start/ }));

describe('StartAdded', () => {
	test('starts only the imports that can run', async () => {
		const fetch = vi.fn(async () => Response.json({ status: 'queued' }));
		vi.stubGlobal('fetch', fetch);
		show([1, 3]);
		expect(screen.getByText(/1 needs a device or a sign-in first/)).toBeDefined();
		await start();
		expect(await screen.findByText('2 imports started.')).toBeDefined();
		expect(fetch.mock.calls.map(([url]: unknown[]) => url)).toEqual([
			'/api/import-tasks/1/run',
			'/api/import-tasks/3/run'
		]);
	});

	test('stops at the first that is refused, and says why', async () => {
		const fetch = vi.fn(async () => Response.json({ message: 'No usage left' }, { status: 402 }));
		vi.stubGlobal('fetch', fetch);
		show([1, 2, 3]);
		await start();
		expect((await screen.findByRole('alert')).textContent).toBe('No usage left');
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	test('has nothing to start when all of them need something', () => {
		show([]);
		expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull();
	});
});
