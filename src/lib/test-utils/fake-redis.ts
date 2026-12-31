/**
 * An in-memory stand-in for the slice of ioredis this app actually uses.
 *
 * Wired up globally in vitest.setup.ts, because the server suite reaches Redis
 * through the LLM response cache on a very common path and oss CI has no Redis
 * service. Without a stand-in the suite would not merely fail, it would HANG:
 * ioredis keeps an offline queue, so a command issued against an unreachable
 * server is held rather than rejected, and the awaiting test waits forever.
 *
 * Faithful where the code under test can tell the difference — `status`, the
 * lazyConnect handshake, PX/EX expiry, SCAN's cursor protocol — and absent
 * everywhere else. It is not a Redis; it is enough of one to test against.
 */

interface Entry {
	value: string;
	/** Epoch ms, or null for no expiry. */
	expiresAt: number | null;
}

type Status = 'wait' | 'ready' | 'end';

/** Translate a Redis glob (only `*` is used here) into an anchored regex. */
function globToRegExp(pattern: string): RegExp {
	const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, (ch) => (ch === '*' ? '\0' : `\\${ch}`));
	return new RegExp(`^${escaped.split('\0').join('.*')}$`);
}

export class FakeRedis {
	private store = new Map<string, Entry>();
	private handlers = new Map<string, ((...args: unknown[]) => void)[]>();

	/**
	 * Mirrors ioredis: a lazyConnect client sits in 'wait' until something asks
	 * it to connect. The LLM cache branches on exactly this, so the fake has to
	 * start where the real client starts.
	 */
	status: Status;

	constructor(options: { lazyConnect?: boolean } = {}) {
		this.status = options.lazyConnect ? 'wait' : 'ready';
	}

	on(event: string, handler: (...args: unknown[]) => void): this {
		const existing = this.handlers.get(event) ?? [];
		existing.push(handler);
		this.handlers.set(event, existing);
		return this;
	}

	async connect(): Promise<void> {
		if (this.status === 'ready') {
			// What ioredis does, and the LLM cache relies on it being harmless.
			throw new Error('Redis is already connecting/connected');
		}
		this.status = 'ready';
	}

	async quit(): Promise<'OK'> {
		this.status = 'end';
		return 'OK';
	}

	disconnect(): void {
		this.status = 'end';
	}

	/** Reads past an expired entry, and drops it, the way Redis does. */
	async get(key: string): Promise<string | null> {
		const entry = this.store.get(key);
		if (!entry) return null;
		if (entry.expiresAt !== null && Date.now() > entry.expiresAt) {
			this.store.delete(key);
			return null;
		}
		return entry.value;
	}

	async set(
		key: string,
		value: string,
		unit?: string,
		ttl?: number,
		only?: 'NX'
	): Promise<'OK' | null> {
		if (only === 'NX' && (await this.get(key)) !== null) return null;
		let expiresAt: number | null = null;
		if (unit && ttl !== undefined) {
			const mode = unit.toUpperCase();
			if (mode === 'PX') expiresAt = Date.now() + ttl;
			else if (mode === 'EX') expiresAt = Date.now() + ttl * 1000;
		}
		this.store.set(key, { value, expiresAt });
		return 'OK';
	}

	async pexpire(key: string, ttl: number): Promise<0 | 1> {
		const entry = this.store.get(key);
		if (!entry) return 0;
		entry.expiresAt = Date.now() + ttl;
		return 1;
	}

	async del(...keys: string[]): Promise<number> {
		let removed = 0;
		for (const key of keys) {
			if (this.store.delete(key)) removed++;
		}
		return removed;
	}

	/**
	 * One pass returns everything and closes the cursor. Real SCAN may need
	 * several, which is why callers loop; returning '0' first time round is a
	 * legal answer to that loop, not a shortcut past it.
	 *
	 * The trailing COUNT arguments callers pass are simply ignored — extra
	 * arguments are harmless in JS, and there is nothing here to page.
	 */
	async scan(_cursor: string, _matchToken: string, pattern: string): Promise<[string, string[]]> {
		const match = globToRegExp(pattern);
		return ['0', [...this.store.keys()].filter((key) => match.test(key))];
	}
}

export default FakeRedis;
