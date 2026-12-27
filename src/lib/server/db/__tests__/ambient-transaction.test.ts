/**
 * The transaction an archive is restored in, taken by code that names no
 * transaction. The database here is a list: a transaction works on a copy and
 * puts it back when it commits.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	afterCommit,
	followAmbientTransaction,
	onRollback,
	runInAmbientTransaction,
	type Transactional
} from '../ambient-transaction';

class Handle implements Transactional {
	constructor(
		public rows: string[],
		readonly name: string
	) {}
	write(row: string) {
		this.rows.push(row);
		return this.name;
	}
	async transaction<T>(body: (tx: Transactional) => Promise<T>): Promise<T> {
		const tx = new Handle([...this.rows], `${this.name}>tx`);
		const result = await body(tx);
		this.rows.splice(0, Infinity, ...tx.rows);
		return result;
	}
}

let pool: Handle;
let db: Handle;
const run = <T>(work: () => Promise<T>) => runInAmbientTransaction(pool, work);

beforeEach(() => {
	pool = new Handle([], 'pool');
	db = followAmbientTransaction(pool);
});

describe('runInAmbientTransaction', () => {
	it('undoes what was written before a failure, however deep it was written', async () => {
		const deep = async () => {
			await Promise.resolve();
			expect(db.write('deep')).toBe('pool>tx');
		};
		await expect(
			run(async () => {
				db.write('one');
				await deep();
				throw new Error('cut off');
			})
		).rejects.toThrow('cut off');

		expect(pool.rows).toEqual([]);
	});

	it('is a savepoint inside another, so one failure can be passed over', async () => {
		await run(async () => {
			db.write('one');
			await run(async () => {
				db.write('two');
				throw new Error('this one only');
			}).catch(() => {});
			db.write('three');
		});

		expect(pool.rows).toEqual(['one', 'three']);
	});

	it('is nobody else’s', async () => {
		let other = '';
		await Promise.all([
			run(async () => {
				await new Promise((resolve) => setTimeout(resolve, 5));
				db.write('in it');
			}),
			(async () => {
				await Promise.resolve();
				other = db.write('beside it');
			})()
		]);

		expect(other).toBe('pool');
	});

	it('is let go of by work that outlives it', async () => {
		let late: Promise<string> | undefined;
		await run(async () => {
			late = new Promise((resolve) => setTimeout(() => resolve(db.write('late')), 5));
		});

		expect(await late).toBe('pool');
	});
});

describe('afterCommit', () => {
	it('waits for the outermost commit, and is on the pool by then', async () => {
		const seen: string[] = [];
		await run(async () => {
			await run(async () => {
				await afterCommit(() => seen.push(db.write('after')));
			});
			expect(seen).toEqual([]);
		});

		expect(seen).toEqual(['pool']);
	});

	it('does not happen after a rollback, of it or of the savepoint it was asked in', async () => {
		const task = vi.fn();
		const failing = async () => {
			await afterCommit(task);
			throw new Error('no');
		};
		await run(failing).catch(() => {});
		await run(() => run(failing).catch(() => {}));

		expect(task).not.toHaveBeenCalled();
	});

	it('happens at once outside a transaction', async () => {
		const task = vi.fn();
		await afterCommit(task);
		expect(task).toHaveBeenCalledOnce();
	});
});

describe('onRollback', () => {
	const failing = (task: () => unknown) => async () => {
		await onRollback(task);
		throw new Error('no');
	};

	it('happens after a rollback, of it or of the savepoint it was asked in', async () => {
		const task = vi.fn();
		await run(failing(task)).catch(() => {});
		expect(task).toHaveBeenCalledOnce();
		await run(() => run(failing(task)).catch(() => {}));
		expect(task).toHaveBeenCalledTimes(2);
	});

	it('happens when only the transaction around its savepoint fails', async () => {
		const task = vi.fn();
		await run(async () => {
			await run(async () => void (await onRollback(task)));
			expect(task).not.toHaveBeenCalled();
			throw new Error('no');
		}).catch(() => {});
		expect(task).toHaveBeenCalledOnce();
	});

	it('does not happen after a commit, nor outside a transaction', async () => {
		const task = vi.fn();
		await run(async () => void (await onRollback(task)));
		await onRollback(task);
		expect(task).not.toHaveBeenCalled();
	});
});
