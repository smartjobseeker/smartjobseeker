/**
 * Which fields have an older version to go back to, per item on the page.
 *
 * Asked once per item rather than once per field: the button of each field only
 * needs a yes or no, and a page has a dozen of them. The versions themselves are
 * fetched when a list is opened. Browser-only: never mutated during SSR.
 */

/** One older text of a field, as `/api/field-history` lists it. */
export interface FieldVersion {
	value: string;
	replacedAt: string;
	replacedBy: 'ui' | 'chat' | 'mcp';
}

/** Saves come at every pause in typing; one question after the last is enough. */
const AFTER_SAVE_MS = 1500;

class FieldHistoryStore {
	/** Field names by item. An item nobody asked about yet is absent. */
	fields = $state<Record<string, string[]>>({});

	#loading: Record<string, Promise<void> | undefined> = {};
	#timers: Record<string, ReturnType<typeof setTimeout> | undefined> = {};

	#url(entity: string, id: number, field?: string): string {
		const query = field === undefined ? '' : `?field=${encodeURIComponent(field)}`;
		return `/api/field-history/${entity}/${id}${query}`;
	}

	has(entity: string, id: number, field: string): boolean {
		return this.fields[`${entity}:${id}`]?.includes(field) ?? false;
	}

	/** Ask which fields have one. A failure leaves the buttons away, nothing more. */
	load(entity: string, id: number): Promise<void> {
		const key = `${entity}:${id}`;
		return (this.#loading[key] ??= (async () => {
			try {
				const res = await fetch(this.#url(entity, id));
				if (res.ok) this.fields[key] = (await res.json()).fields ?? [];
			} catch {
				// Offline, or the page is closing.
			} finally {
				this.#loading[key] = undefined;
			}
		})());
	}

	/**
	 * The item was saved, so a field may have its first older version now.
	 * Nothing to do for an item no button has asked about, like a row of a list
	 * whose popup was never opened.
	 */
	saved(entity: string, id: number): void {
		const key = `${entity}:${id}`;
		if (!(key in this.#loading)) return;
		clearTimeout(this.#timers[key]);
		this.#timers[key] = setTimeout(() => void this.load(entity, id), AFTER_SAVE_MS);
	}

	/** Newest first. Throws when they cannot be read. */
	async versions(entity: string, id: number, field: string): Promise<FieldVersion[]> {
		const res = await fetch(this.#url(entity, id, field));
		if (!res.ok) throw new Error('Could not load the older versions.');
		return (await res.json()).versions;
	}

	/** Keep what the field holds now, before `value` replaces it. Throws when it did not work. */
	async keepBeforeRestore(entity: string, id: number, field: string, value: string) {
		const res = await fetch(this.#url(entity, id, field), {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ value })
		});
		if (!res.ok) throw new Error('Could not restore this version. Nothing was changed.');
	}

	/** Throws when it did not work. */
	async clear(entity: string, id: number, field: string): Promise<void> {
		const res = await fetch(this.#url(entity, id, field), { method: 'DELETE' });
		if (!res.ok) throw new Error('Could not clear the history.');
		await this.load(entity, id);
	}
}

export const fieldHistory = new FieldHistoryStore();
