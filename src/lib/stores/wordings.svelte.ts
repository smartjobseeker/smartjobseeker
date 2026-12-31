/**
 * Client-side store behind the wording switch on every <TranslatableField>.
 *
 * The alternatives of the selected profile, fetched once for the whole page
 * the way the translations are, so any field can show its own without the
 * page knowing it has any. Which wording a field is showing is kept per field
 * here too: a field that is re-created (a list reordered, a tab switched)
 * keeps showing the wording it was on.
 *
 * Edits are drafts held here and saved a moment after they stop changing, each
 * through an `autoSaveField` made on its first edit, which gives it an Undo like
 * the rest of the profile's fields. Browser-only: never mutated during
 * SSR.
 */

import { browser } from '$app/env';
import { SvelteMap } from 'svelte/reactivity';
import {
	autoSaveField,
	type AutoSaveField,
	type SaveStatus
} from '#lib/components/auto-save.svelte.ts';
import { variantTargetKey, wordingName, type FieldVariant } from '#lib/field-variants.ts';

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

const SAVE_DEBOUNCE_MS = 700;

/**
 * How long a fetched list is trusted. Other pages write wordings too (a job's
 * document panel writes one for that job), and this store outlives a
 * navigation, so a field mounting after this long fetches again rather than
 * showing the list as it was when the session started.
 */
const STALE_AFTER_MS = 30_000;

const draftOf = (v: FieldVariant): WordingDraft => ({
	label: v.label,
	value: v.value,
	note: v.note ?? ''
});

const sameDraft = (a: WordingDraft, b: WordingDraft) =>
	a.label === b.label && a.value === b.value && a.note === b.note;

const trimmed = (d: WordingDraft): WordingDraft => ({
	label: d.label.trim(),
	value: d.value.trim(),
	note: d.note.trim()
});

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
	/** What is being typed, per alternative that was edited on this page. */
	#drafts = new SvelteMap<number, AutoSaveField<WordingDraft>>();

	#loadPromise: Promise<void> | null = null;
	#loadedAt = 0;

	/**
	 * Fetch the profile's alternatives; calls while one fetch is out, or soon
	 * after it, reuse it. A stale list is not fetched again while an edit is
	 * waiting to save, so a refresh cannot land under a draft.
	 */
	ensureLoaded(): Promise<void> {
		if (!browser) return Promise.resolve();
		const stale = Date.now() - this.#loadedAt > STALE_AFTER_MS;
		if (this.loaded && stale && !this.#unsaved()) {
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
						this.#syncDrafts();
					}
				} finally {
					this.loaded = true;
					this.#loadedAt = Date.now();
				}
			})();
		}
		return this.#loadPromise;
	}

	#unsaved(): boolean {
		return [...this.#drafts.values()].some((draft) => draft.dirty);
	}

	/** Drafts of rows that are gone go with them, and one with nothing unsaved follows its row. */
	#syncDrafts(): void {
		for (const [id, draft] of this.#drafts) {
			const row = this.list.find((v) => v.id === id);
			if (!row) this.#drop(id);
			else if (!draft.dirty && !sameDraft(trimmed(draft.saved), trimmed(draftOf(row)))) {
				draft.reset(draftOf(row));
			}
		}
	}

	#drop(variantId: number): void {
		this.#drafts.get(variantId)?.destroy();
		this.#drafts.delete(variantId);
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
		this.selected[variantTargetKey(entity, id, field)] = variantId;
	}

	/** One alternative as it is being typed, or as it is stored. */
	draft(variantId: number): WordingDraft | null {
		const typed = this.#drafts.get(variantId)?.value;
		if (typed) return typed;
		const row = this.list.find((v) => v.id === variantId);
		return row ? draftOf(row) : null;
	}

	/** The name a wording is listed by: what is being typed, or the row's. */
	nameOf(v: FieldVariant): string {
		const d = this.#drafts.get(v.id)?.value;
		return wordingName(d ? { ...v, label: d.label } : v, this.list);
	}

	/** How saving an alternative goes, once it was edited on this page. */
	saveOf(variantId: number): SaveStatus | undefined {
		return this.#drafts.get(variantId);
	}

	/** Change a draft and save it a moment after it stops changing. */
	edit(variantId: number, patch: Partial<WordingDraft>): void {
		let draft = this.#drafts.get(variantId);
		if (!draft) {
			const row = this.list.find((v) => v.id === variantId);
			if (!row) return;
			draft = autoSaveField<WordingDraft>({
				initial: draftOf(row),
				equal: sameDraft,
				// The server refuses an empty wording (the way to say "use my own
				// text" is to pick none), so an emptied box waits for text instead.
				canSave: (d) => d.value.trim() !== '',
				debounceMs: SAVE_DEBOUNCE_MS,
				save: (d) => this.#save(variantId, d),
				// The field left the page while this was on its way.
				onSaved: () => {
					if (this.#drafts.get(variantId)?.away) this.#drop(variantId);
				}
			});
			this.#drafts.set(variantId, draft);
		}
		draft.away = false;
		draft.set({ ...draft.value, ...patch });
	}

	/** Save now what is still waiting (on blur, on leaving the page). */
	flush(variantId: number): void {
		this.#drafts.get(variantId)?.flush();
	}

	/** The field is on the page, and with it what could not be saved before it left. */
	claim(variantId: number): void {
		const draft = this.#drafts.get(variantId);
		if (draft) draft.away = false;
	}

	/**
	 * The field left the page, and its Undo with it. What is still unsaved goes
	 * out first; a wording that could not be saved stays, with its Retry.
	 */
	release(variantId: number): void {
		const draft = this.#drafts.get(variantId);
		if (!draft) return;
		draft.flush();
		if (draft.status === 'saving' || draft.status === 'error') draft.away = true;
		else this.#drop(variantId);
	}

	#toRow(variantId: number, d: WordingDraft): void {
		const row = this.list.find((v) => v.id === variantId);
		if (!row) return;
		row.label = d.label.trim();
		row.value = d.value.trim();
		row.note = d.note.trim() || null;
	}

	async #save(variantId: number, d: WordingDraft): Promise<void> {
		const res = await fetch('/api/field-variants', {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id: variantId, label: d.label, value: d.value, note: d.note })
		});
		if (!res.ok) throw new Error('Save failed');
		this.#toRow(variantId, d);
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
					label: '',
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
		this.#drop(variant.id);
		const key = variantTargetKey(variant.entity, variant.entity_id, variant.field);
		if (this.selected[key] === variant.id) this.selected[key] = null;
		return null;
	}
}

export const wordings = new WordingStore();
