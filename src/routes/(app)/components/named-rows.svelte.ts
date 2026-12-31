/**
 * Saves as you type for the rows of a list that is edited in place: a skill, or
 * a skill category. One `autoSaveField` per row that has been opened.
 *
 * What it adds to `autoSaveField` is the name. A row just added is not saved
 * before it has one, and a saved row keeps its last one while the box is empty.
 *
 * Rows are known by the object itself, as in `OpenRows`.
 */
import { onDestroy } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import {
	autoSaveField,
	type AutoSaveField,
	type SaveStatus
} from '#lib/components/auto-save.svelte.ts';

export interface NamedRowsOptions<R extends object, V extends { name: string }> {
	/** The row's fields that are saved. */
	read: (row: R) => V;
	/** Put saved values in the row: an Undo changes them outside the inputs. */
	write: (row: R, value: V) => void;
	/** Store it, or throw. `previous` is what was last stored. */
	save: (row: R, value: V, previous: V) => Promise<void>;
}

interface Entry<V> {
	field: AutoSaveField<V>;
	status: SaveStatus;
	/** The last name sent, or the one the row came with. Empty for a row never sent. */
	lastName: string;
	/** Ends the field's effects. */
	end: () => void;
}

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export class NamedRows<R extends object, V extends { name: string }> {
	#entries = new SvelteMap<R, Entry<V>>();
	#opts: NamedRowsOptions<R, V>;

	/** Call while the component is being set up: it saves what is left when that goes. */
	constructor(opts: NamedRowsOptions<R, V>) {
		this.#opts = opts;
		onDestroy(() => this.keepOnly([]));
	}

	/** Start saving this row. Call it when its editor opens. */
	open(row: R): void {
		if (!this.#entries.has(row)) this.#entries.set(row, this.#create(row));
	}

	/** What the row holds, with its last name while the box is empty. */
	#held(row: R, lastName: string): V {
		const value = this.#opts.read(row);
		return value.name.trim() ? value : { ...value, name: lastName };
	}

	#create(row: R): Entry<V> {
		const { read, write, save } = this.#opts;
		let undoable = $state(false);
		// In a root of its own: a row can be opened in an effect, and the field
		// would end with that effect's next run.
		let field!: AutoSaveField<V>;
		const end = $effect.root(() => {
			field = autoSaveField<V>({
				initial: read(row),
				equal,
				debounceMs: 700,
				save: async (value, previous) => {
					entry.lastName = value.name;
					await save(row, value, previous);
					// Before its first save it had no name, which cannot be put back.
					undoable = previous.name.trim() !== '';
				},
				onSaved: (value) => {
					// Not over something typed while this was being saved.
					if (!equal(field.value, value)) return;
					if (!equal(this.#held(row, entry.lastName), value)) write(row, value);
				}
			});
		});
		const status: SaveStatus = {
			get status() {
				return field.status;
			},
			get error() {
				return field.error;
			},
			get canUndo() {
				return field.canUndo && undoable;
			},
			undo: field.undo,
			retry: field.retry
		};
		const entry: Entry<V> = { field, status, lastName: field.saved.name, end };
		return entry;
	}

	/** The row changed: save it after a pause. Reads the row, so an effect can call it. */
	changed(row: R): void {
		const entry = this.#entries.get(row);
		if (!entry) return;
		const value = this.#held(row, entry.lastName);
		if (value.name.trim()) entry.field.set(value);
		else entry.field.reset(value);
	}

	/** Save now what `changed` was waiting with. */
	flush(row: R): void {
		this.#entries.get(row)?.field.flush();
	}

	/** The editor closes. False for a row that never got a name: the caller drops it. */
	close(row: R): boolean {
		const entry = this.#entries.get(row);
		if (!entry) return true;
		const value = this.#held(row, entry.lastName);
		if (!value.name.trim()) {
			this.forget(row);
			return false;
		}
		if (!equal(this.#opts.read(row), value)) this.#opts.write(row, value);
		this.changed(row);
		this.flush(row);
		return true;
	}

	status(row: R): SaveStatus | undefined {
		return this.#entries.get(row)?.status;
	}

	/** The row is going away: drop what was not saved yet. */
	forget(row: R): void {
		const entry = this.#entries.get(row);
		if (!entry) return;
		entry.field.destroy();
		entry.end();
		this.#entries.delete(row);
	}

	/** Only these rows are still there. Saves the others' last edits first. */
	keepOnly(rows: readonly R[]): void {
		for (const row of [...this.#entries.keys()]) {
			if (rows.includes(row)) continue;
			this.flush(row);
			this.forget(row);
		}
	}
}
