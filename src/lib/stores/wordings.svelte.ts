/**
 * Client-side store behind the wording switch on every <TranslatableField>.
 *
 * The alternatives of the selected profile, fetched once for the whole page
 * the way the translations are, so any field can show its own without the
 * page knowing it has any. Which wording a field is showing is kept per field
 * here too: a field that is re-created (a list reordered, a tab switched)
 * keeps showing the wording it was on.
 *
 * Edits are drafts held here and saved a moment after they stop changing,
 * like the rest of the profile's fields. Browser-only: never mutated during
 * SSR.
 */

import { browser } from '$app/env';
import { variantTargetKey, type FieldVariant } from '#lib/field-variants.ts';

/** One of the profile's versions; `application_id` set is a tailored one. */
export interface WordingVersion {
	id: number;
	name: string;
	application_id: number | null;
}

/** A version printing a wording, by its own pick (`from` null) or one it builds on. */
export interface WordingUse {
	variant_id: number;
	version_id: number;
	from: number | null;
}

export interface WordingDraft {
	label: string;
	value: string;
	note: string;
}

export type WordingSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const SAVE_DEBOUNCE_MS = 700;

/**
 * How long a fetched list is trusted. Other pages write wordings too (a job's
 * document panel writes one for that job), and this store outlives a
 * navigation, so a field mounting after this long fetches again rather than
 * showing the list as it was when the session started.
 */
const STALE_AFTER_MS = 30_000;

const bySort = (a: FieldVariant, b: FieldVariant) => (a.sort ?? 0) - (b.sort ?? 0) || a.id - b.id;

class WordingStore {
	/** Every alternative the profile holds. */
	list = $state<FieldVariant[]>([]);
	/** The profile's document templates, which a wording can be the default in. */
	templates = $state<{ id: number; name: string }[]>([]);
	/** Which wording each template uses by default, as (wording, template) pairs. */
	defaults = $state<{ variant_id: number; template_id: number }[]>([]);
	/** The profile's versions, library and tailored. */
	versions = $state<WordingVersion[]>([]);
	/** Which version prints which wording, inherited picks included. */
	uses = $state<WordingUse[]>([]);
	loaded = $state(false);
	/** The wording each field shows, by target key; absent or null is the field's own text. */
	selected = $state<Record<string, number | null>>({});
	/** What is being typed, per alternative, once its wording has been opened. */
	drafts = $state<Record<number, WordingDraft>>({});
	status = $state<Record<number, WordingSaveStatus>>({});

	#loadPromise: Promise<void> | null = null;
	#loadedAt = 0;
	#timers: Record<number, ReturnType<typeof setTimeout>> = {};

	/**
	 * Fetch the profile's alternatives; calls while one fetch is out, or soon
	 * after it, reuse it. A stale list is not fetched again while an edit is
	 * waiting to save, so a refresh cannot land under a draft.
	 */
	ensureLoaded(): Promise<void> {
		if (!browser) return Promise.resolve();
		const stale = Date.now() - this.#loadedAt > STALE_AFTER_MS;
		if (this.loaded && stale && Object.keys(this.#timers).length === 0) {
			this.#loadPromise = null;
		}
		if (!this.#loadPromise) {
			this.#loadPromise = (async () => {
				try {
					const res = await fetch('/api/field-variants');
					if (res.ok) {
						const data = await res.json();
						this.list = (data.variants ?? []) as FieldVariant[];
						this.templates = Array.isArray(data.templates) ? data.templates : [];
						this.defaults = Array.isArray(data.defaults) ? data.defaults : [];
						this.#takeUses(data);
						// Drafts of rows that are gone go with them; the rest stay, since
						// they are what the applicant last typed.
						for (const id of Object.keys(this.drafts)) {
							if (!this.list.some((v) => v.id === Number(id))) delete this.drafts[Number(id)];
						}
					}
				} finally {
					this.loaded = true;
					this.#loadedAt = Date.now();
				}
			})();
		}
		return this.#loadPromise;
	}

	#takeUses(data: { versions?: unknown; uses?: unknown }): void {
		this.versions = Array.isArray(data.versions) ? (data.versions as WordingVersion[]) : [];
		this.uses = Array.isArray(data.uses) ? (data.uses as WordingUse[]) : [];
	}

	/** Fetch again, after something else wrote wordings (a job's page, an import). */
	async reload(): Promise<void> {
		this.#loadPromise = null;
		await this.ensureLoaded();
	}

	/** One field's alternatives, in the applicant's order. */
	for(entity: string, id: number, field: string): FieldVariant[] {
		return this.list
			.filter((v) => v.entity === entity && v.entity_id === id && v.field === field)
			.sort(bySort);
	}

	/** The alternative a field shows, or null for its own text. */
	current(entity: string, id: number, field: string): FieldVariant | null {
		const chosen = this.selected[variantTargetKey(entity, id, field)];
		if (chosen == null) return null;
		return this.list.find((v) => v.id === chosen) ?? null;
	}

	/** Show one of a field's alternatives, or its own text (null). */
	select(entity: string, id: number, field: string, variantId: number | null): void {
		if (variantId !== null) this.draft(variantId);
		this.selected[variantTargetKey(entity, id, field)] = variantId;
	}

	/**
	 * The draft of one alternative, made from the row the first time. Owned
	 * here from then on: the row is refreshed by saves, and re-seeding from it
	 * would put back what was there a keystroke ago.
	 */
	draft(variantId: number): WordingDraft | null {
		if (!this.drafts[variantId]) {
			const v = this.list.find((row) => row.id === variantId);
			if (!v) return null;
			this.drafts[variantId] = { label: v.label, value: v.value, note: v.note ?? '' };
		}
		return this.drafts[variantId];
	}

	/** The name a wording is listed by: what is being typed, or the row's. */
	nameOf(v: FieldVariant): string {
		return this.drafts[v.id]?.label.trim() || v.label;
	}

	statusOf(variantId: number): WordingSaveStatus {
		return this.status[variantId] ?? 'idle';
	}

	/** Change a draft and save it a moment after it stops changing. */
	edit(variantId: number, patch: Partial<WordingDraft>): void {
		const d = this.draft(variantId);
		if (!d) return;
		Object.assign(d, patch);
		if (this.#timers[variantId]) clearTimeout(this.#timers[variantId]);
		this.#timers[variantId] = setTimeout(() => void this.#save(variantId), SAVE_DEBOUNCE_MS);
	}

	/** Save now what is still waiting (on blur, on leaving the page). */
	flush(variantId: number): void {
		if (!this.#timers[variantId]) return;
		clearTimeout(this.#timers[variantId]);
		void this.#save(variantId);
	}

	flushAll(): void {
		for (const id of Object.keys(this.#timers)) this.flush(Number(id));
	}

	async #save(variantId: number): Promise<void> {
		delete this.#timers[variantId];
		const d = this.drafts[variantId];
		// The server refuses an empty wording (the way to say "use my own
		// text" is to pick none), so an emptied box waits for text instead.
		if (!d || !d.value.trim()) return;
		this.status[variantId] = 'saving';
		try {
			const res = await fetch('/api/field-variants', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id: variantId, label: d.label, value: d.value, note: d.note })
			});
			this.status[variantId] = res.ok ? 'saved' : 'error';
			if (res.ok) {
				const row = this.list.find((v) => v.id === variantId);
				if (row) {
					row.label = d.label.trim() || 'Alternative';
					row.value = d.value.trim();
					row.note = d.note.trim() || null;
				}
			}
		} catch {
			this.status[variantId] = 'error';
		}
		if (this.status[variantId] === 'saved') {
			setTimeout(() => {
				if (this.status[variantId] === 'saved') this.status[variantId] = 'idle';
			}, 1500);
		}
	}

	/** The templates a wording is the default in. */
	templatesOf(variantId: number): number[] {
		return this.defaults.filter((d) => d.variant_id === variantId).map((d) => d.template_id);
	}

	/**
	 * Make a wording the default in these templates, and in no others. A
	 * template has one default per field, so the field's other wordings lose
	 * these templates, here as on the server. Shown at once; put back if the
	 * save fails. Returns an error to show, or null.
	 */
	async setTemplates(variant: FieldVariant, templateIds: number[]): Promise<string | null> {
		const previous = this.defaults;
		const siblings = new Set(
			this.for(variant.entity, variant.entity_id, variant.field).map((v) => v.id)
		);
		this.defaults = [
			...this.defaults.filter(
				(d) =>
					d.variant_id !== variant.id &&
					!(siblings.has(d.variant_id) && templateIds.includes(d.template_id))
			),
			...templateIds.map((template_id) => ({ variant_id: variant.id, template_id }))
		];
		try {
			const res = await fetch('/api/field-variants/templates', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id: variant.id, templateIds })
			});
			if (res.ok) return null;
		} catch {
			// fall through to the rollback
		}
		this.defaults = previous;
		return 'Could not save the templates';
	}

	/** The versions that print a wording, by their own pick or one they build on. */
	usesOf(variantId: number): WordingUse[] {
		return this.uses.filter((u) => u.variant_id === variantId);
	}

	/**
	 * Make one version print this wording (`on`), or the field's own text
	 * instead. The same write as the version page's picker
	 * (/api/field-variants/pick), so a choice made here shows there and the
	 * other way round. Off means the field's own text rather than "whatever
	 * it would print otherwise": that is the one outcome the applicant can
	 * predict from here, where the versions it builds on and the templates are
	 * not in view.
	 *
	 * Shown at once for this version; then the uses are fetched again, because
	 * versions that build on this one change with it. Returns an error to show,
	 * or null.
	 */
	async setUse(variant: FieldVariant, versionId: number, on: boolean): Promise<string | null> {
		const previous = this.uses;
		const siblings = new Set(
			this.for(variant.entity, variant.entity_id, variant.field).map((v) => v.id)
		);
		this.uses = [
			...this.uses.filter((u) => !(u.version_id === versionId && siblings.has(u.variant_id))),
			...(on ? [{ variant_id: variant.id, version_id: versionId, from: null }] : [])
		];
		try {
			const res = await fetch('/api/field-variants/pick', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					versionId,
					entity: variant.entity,
					entityId: variant.entity_id,
					field: variant.field,
					variantId: on ? variant.id : null
				})
			});
			if (res.ok) {
				void this.#refreshUses();
				return null;
			}
		} catch {
			// fall through to the rollback
		}
		this.uses = previous;
		return 'Could not save the version';
	}

	/** The versions and uses alone, so a refresh cannot touch a wording being typed. */
	async #refreshUses(): Promise<void> {
		try {
			const res = await fetch('/api/field-variants');
			if (res.ok) this.#takeUses(await res.json());
		} catch {
			// the optimistic state stands until the next load
		}
	}

	/**
	 * Add an alternative to a field, as a copy of the text it has now, and show
	 * it. A copy because an alternative is almost always an edit of the field
	 * rather than a blank page. Returns an error to show, or null.
	 */
	async add(entity: string, id: number, field: string, from: string): Promise<string | null> {
		if (!from.trim()) return 'Write the field first: an alternative starts as a copy of it.';
		try {
			const res = await fetch('/api/field-variants', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					entity,
					entityId: id,
					field,
					label: `Alternative ${this.for(entity, id, field).length + 1}`,
					value: from
				})
			});
			if (!res.ok) return (await res.text().catch(() => '')) || 'Could not add an alternative';
			const variant = (await res.json()).variant as FieldVariant;
			this.list.push(variant);
			this.select(entity, id, field, variant.id);
			return null;
		} catch {
			return 'Could not add an alternative';
		}
	}

	/**
	 * Delete one. Its picks and translations go with it on the server, and
	 * every version that used it prints the field's own text again. Returns an
	 * error to show, or null.
	 */
	async remove(variant: FieldVariant): Promise<string | null> {
		if (this.#timers[variant.id]) clearTimeout(this.#timers[variant.id]);
		delete this.#timers[variant.id];
		try {
			const res = await fetch('/api/field-variants', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ id: variant.id })
			});
			if (!res.ok) return 'Could not delete';
		} catch {
			return 'Could not delete';
		}
		this.list = this.list.filter((v) => v.id !== variant.id);
		this.defaults = this.defaults.filter((d) => d.variant_id !== variant.id);
		this.uses = this.uses.filter((u) => u.variant_id !== variant.id);
		delete this.drafts[variant.id];
		const key = variantTargetKey(variant.entity, variant.entity_id, variant.field);
		if (this.selected[key] === variant.id) this.selected[key] = null;
		return null;
	}
}

export const wordings = new WordingStore();
