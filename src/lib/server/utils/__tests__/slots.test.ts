import { describe, expect, it } from 'vitest';
import { createSlots, createTurns, TooManyWaitingError } from '../slots';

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

describe('createSlots, by whose they are', () => {
	/** Ask for a slot for each owner in turn; `end(i)` gives the i-th back. */
	function line(slots: ReturnType<typeof createSlots>, owners: string[]) {
		const started: string[] = [];
		const releases: (() => void)[] = [];
		owners.forEach((owner, i) => {
			void slots.take(owner).then((release) => {
				started.push(owner);
				releases[i] = release;
			});
		});
		return { started, end: (i: number) => (releases[i](), settle()) };
	}

	it('lets the next person in before the rest of a long line', async () => {
		const { started, end } = line(createSlots(2), ['a', 'a', 'a', 'a', 'b', 'c']);
		await settle();
		expect(started).toEqual(['a', 'a']);
		await end(0);
		expect(started).toEqual(['a', 'a', 'b']);
		await end(1);
		// Nobody but b has one now: a had its turns, c none yet.
		expect(started).toEqual(['a', 'a', 'b', 'c']);
		await end(4);
		expect(started).toEqual(['a', 'a', 'b', 'c', 'a']);
	});

	it('lets a newcomer in before the long lines of two people who hold a slot each', async () => {
		const { started, end } = line(createSlots(2), ['a', 'b', 'a', 'a', 'b', 'b', 'c', 'c']);
		await settle();
		await end(0);
		expect(started).toEqual(['a', 'b', 'c']);
		// Then they take turns.
		await end(1);
		expect(started).toEqual(['a', 'b', 'c', 'a']);
		await end(6);
		expect(started).toEqual(['a', 'b', 'c', 'a', 'b']);
	});

	it('refuses one more for a person with a full line, and nobody else', async () => {
		const slots = createSlots(1, { maxWaiting: 2 });
		const release = await slots.take('a');
		const waiting = [slots.take('a'), slots.take('a')];
		await expect(slots.take('a')).rejects.toBeInstanceOf(TooManyWaitingError);
		const other = slots.take('b');
		release();
		(await other)();
		await waiting[0];
		// One got its turn, so there is room for another.
		void slots.take('a');
		await expect(slots.take('a')).rejects.toBeInstanceOf(TooManyWaitingError);
	});
});

describe('createTurns', () => {
	it('refuses one too many for a key, and lets another key in', () => {
		const turns = createTurns(2);
		const leave = turns.enter('a')!;
		turns.enter('a');
		expect(turns.enter('a')).toBeNull();
		expect(turns.enter('b')).not.toBeNull();
		// Ending the same turn twice frees one place, not two.
		leave();
		leave();
		expect(turns.enter('a')).not.toBeNull();
		expect(turns.enter('a')).toBeNull();
	});
});
