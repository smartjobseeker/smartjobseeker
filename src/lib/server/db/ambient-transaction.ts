/**
 * One transaction around code that takes no transaction.
 *
 * Restoring an archive writes through a dozen modules that each import
 * `dbDirect`. To make that all or nothing, each would have to take the handle
 * and pass it on, and the one that forgot would write outside the transaction
 * without anything saying so. So the transaction is ambient: inside
 * `inDirectTransaction`, `dbDirect` is the transaction, for that call and
 * everything it awaits, and for nobody else.
 *
 * Two things follow from it:
 *
 * - What a rollback cannot undo has to wait. Unlinking a file, or starting work
 *   nobody awaits, goes through `afterCommit`. What cannot wait, such as the
 *   bytes of a file whose row is written here, is undone by `onRollback`.
 * - A failed statement ends the transaction, also when its error is caught.
 *   Code that means to carry on after one runs it in an `inDirectTransaction`
 *   of its own, which in here is a savepoint.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

/** What a drizzle database and a drizzle transaction have in common here. */
export interface Transactional {
	transaction<T>(body: (tx: Transactional) => Promise<T>): Promise<T>;
}

interface Ambient {
	tx: Transactional;
	outer: Ambient | undefined;
	/** False once it committed or rolled back: its connection is someone else's by then. */
	open: boolean;
	afterCommit: (() => unknown)[];
	onRollback: (() => unknown)[];
}

const ambient = new AsyncLocalStorage<Ambient>();

/**
 * The innermost transaction that is still open. Work that nobody awaited keeps
 * the context it was started in and can outlive the transaction.
 */
function current(): Ambient | undefined {
	let store = ambient.getStore();
	while (store && !store.open) store = store.outer;
	return store;
}

/** `direct`, or the transaction it is in at the moment it is used. */
export function followAmbientTransaction<T extends object>(direct: T): T {
	return new Proxy(direct, {
		get(target, prop) {
			const tx = current()?.tx;
			// The pool's own handle (`$client`) is not on a transaction.
			const from = tx && prop in tx ? tx : target;
			return Reflect.get(from, prop, from);
		}
	});
}

/**
 * Run `work` with every `dbDirect` call in it inside one transaction on
 * `direct`. Inside another one it is a savepoint of that: when it throws, only
 * what it did is undone.
 */
export async function runInAmbientTransaction<T>(
	direct: Transactional,
	work: () => Promise<T>
): Promise<T> {
	const outer = current();
	const afterCommit: Ambient['afterCommit'] = [];
	const onRollback: Ambient['onRollback'] = [];
	let result: T;
	try {
		result = await (outer?.tx ?? direct).transaction(async (tx) => {
			const store: Ambient = { tx, outer, open: true, afterCommit, onRollback };
			try {
				return await ambient.run(store, work);
			} finally {
				store.open = false;
			}
		});
	} catch (err) {
		for (const task of onRollback) {
			try {
				await task();
			} catch (taskErr) {
				console.error('[db] undoing work after a rollback failed:', taskErr);
			}
		}
		throw err;
	}
	if (outer) {
		// Neither committed nor safe from a rollback until the outermost one is.
		outer.afterCommit.push(...afterCommit);
		outer.onRollback.push(...onRollback);
		return result;
	}
	for (const task of afterCommit) {
		try {
			await task();
		} catch (err) {
			// What was asked for is saved; this was the tidying up after it.
			console.error('[db] work after a commit failed:', err);
		}
	}
	return result;
}

/**
 * Do this once the ambient transaction has committed, and not at all when it
 * rolls back. Outside a transaction, do it now.
 */
export async function afterCommit(task: () => unknown): Promise<void> {
	const store = current();
	if (store) store.afterCommit.push(task);
	else await task();
}

/**
 * Do this when the ambient transaction rolls back, the savepoint it was asked
 * in or any around it, and not at all when it commits. Outside a transaction
 * there is nothing to undo.
 */
export function onRollback(task: () => unknown): void {
	current()?.onRollback.push(task);
}
