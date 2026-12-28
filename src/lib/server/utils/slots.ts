/**
 * At most so many of something at once in this process; whoever comes after
 * waits for a turn, in the order they asked.
 *
 * For work that is heavy in itself (a browser, an archive in memory), where a
 * rate limit does not help: what hurts is how many run together. Whoever holds
 * a slot must not wait for another of the same kind.
 */
export interface Slots {
	/** Wait for a slot. Giving it back a second time does nothing. */
	take(): Promise<() => void>;
	/** Run `work` in a slot, given back however it ends. */
	run<T>(work: () => Promise<T>): Promise<T>;
}

export function createSlots(max: number): Slots {
	let free = max;
	const waiting: (() => void)[] = [];

	async function take(): Promise<() => void> {
		if (free > 0) free--;
		else await new Promise<void>((resolve) => waiting.push(resolve));
		let held = true;
		return () => {
			if (!held) return;
			held = false;
			// Handed straight to the next in line, so nobody new gets in between.
			const next = waiting.shift();
			if (next) next();
			else free++;
		};
	}

	return {
		take,
		async run(work) {
			const release = await take();
			try {
				return await work();
			} finally {
				release();
			}
		}
	};
}

/** At most so many at once for each key, and no waiting: one more is refused. */
export interface Turns {
	/** A function that ends the turn, or null when the key has all of its turns. */
	enter(key: string): (() => void) | null;
}

export function createTurns(max: number): Turns {
	const held = new Map<string, number>();
	return {
		enter(key) {
			const now = held.get(key) ?? 0;
			if (now >= max) return null;
			held.set(key, now + 1);
			let mine = true;
			return () => {
				if (!mine) return;
				mine = false;
				const left = (held.get(key) ?? 1) - 1;
				if (left > 0) held.set(key, left);
				else held.delete(key);
			};
		}
	};
}
