import { describe, expect, it } from 'vitest';
import { createSlots } from '../slots';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('createSlots', () => {
	it('lets so many in at once, and the rest in the order they asked', async () => {
		const slots = createSlots(2);
		const started: number[] = [];
		const finish: (() => void)[] = [];
		const all = [0, 1, 2, 3].map((i) =>
			slots.run(async () => {
				started.push(i);
				await new Promise<void>((resolve) => (finish[i] = resolve));
			})
		);
		await settle();
		expect(started).toEqual([0, 1]);
		finish[1]();
		await settle();
		expect(started).toEqual([0, 1, 2]);
		finish[0]();
		await settle();
		expect(started).toEqual([0, 1, 2, 3]);
		finish[2]();
		finish[3]();
		await Promise.all(all);
	});

	it('gives a slot back when the work fails', async () => {
		const slots = createSlots(1);
		await expect(slots.run(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
		expect(await slots.run(async () => 'next')).toBe('next');
	});

	it('gives it back once, however often it is asked to', async () => {
		const slots = createSlots(1);
		const release = await slots.take();
		release();
		release();
		await slots.take();
		let second = false;
		void slots.take().then(() => (second = true));
		await settle();
		expect(second).toBe(false);
	});
});
