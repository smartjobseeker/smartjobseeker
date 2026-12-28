/**
 * At most so many of something at once in this process; whoever comes after
 * waits for a turn.
 *
 * Turns go in the order they were asked for, unless the asker says who they are
 * for: then whoever holds the fewest slots goes first, and of those whoever had
 * a turn longest ago, so that the long lines of a few people do not stand in
 * front of everybody else's (SEC-006).
 *
 * For work that is heavy in itself (a browser, an archive in memory), where a
 * rate limit does not help: what hurts is how many run together. Whoever holds
 * a slot must not wait for another of the same kind.
 */
export interface Slots {
	/**
	 * Wait for a slot. Giving it back a second time does nothing. Rejects with a
	 * `TooManyWaitingError` when `owner` has `maxWaiting` in line already.
	 */
	take(owner?: string): Promise<() => void>;
	/** Run `work` in a slot, given back however it ends. */
	run<T>(work: () => Promise<T>): Promise<T>;
}

export class TooManyWaitingError extends Error {
	constructor() {
		super('Too many of these are waiting already. Please try again in a moment.');
		this.name = 'TooManyWaitingError';
	}
}

/** `maxWaiting`: how many one owner may have in line. */
export function createSlots(max: number, { maxWaiting = Infinity } = {}): Slots {
	let free = max;
	const waiting: { owner?: string; start: () => void }[] = [];
	/** Slots in use by each owner that holds any. */
	const using = new Map<string, number>();
	/** When each owner last got a slot, counted in slots handed out while there was a line. */
	const lastTurn = new Map<string | undefined, number>();
	let turns = 0;

	function count(owner: string | undefined, by: 1 | -1) {
		if (owner === undefined) return;
		const now = (using.get(owner) ?? 0) + by;
		if (now > 0) using.set(owner, now);
		else using.delete(owner);
	}
	function start(owner: string | undefined) {
		count(owner, 1);
		lastTurn.set(owner, ++turns);
	}
	const usedBy = (owner?: string) => (owner === undefined ? 0 : (using.get(owner) ?? 0));

	/** Whether `a` goes before `b`, which asked earlier. */
	function goesFirst(a: string | undefined, b: string | undefined) {
		const fewer = usedBy(a) - usedBy(b);
		return fewer !== 0 ? fewer < 0 : (lastTurn.get(a) ?? 0) < (lastTurn.get(b) ?? 0);
	}

	function next() {
		if (waiting.length === 0) return undefined;
		let best = 0;
		for (let i = 1; i < waiting.length; i++) {
			if (goesFirst(waiting[i].owner, waiting[best].owner)) best = i;
		}
		return waiting.splice(best, 1)[0];
	}

	async function take(owner?: string): Promise<() => void> {
		if (free > 0) {
			free--;
			start(owner);
		} else {
			if (owner !== undefined && waiting.filter((w) => w.owner === owner).length >= maxWaiting) {
				throw new TooManyWaitingError();
			}
			await new Promise<void>((resolve) => waiting.push({ owner, start: resolve }));
		}
		let held = true;
		return () => {
			if (!held) return;
			held = false;
			count(owner, -1);
			// Handed straight to the next in line, so nobody new gets in between.
			const following = next();
			if (following) {
				start(following.owner);
				following.start();
			} else {
				free++;
				// Nobody is waiting, so nobody has to be let in before another.
				for (const owner of lastTurn.keys()) if (usedBy(owner) === 0) lastTurn.delete(owner);
			}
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
