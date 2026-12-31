/**
 * Client-side store backing the inline <TranslatableField> tabs.
 *
 * A single shared `activeLocale` drives every field on the page (switch one to
 * NL → all switch), and one lazy fetch loads the selected profile's overlays.
 * Edits debounce-save to /api/translations independently of each form's own
 * save button, each through an `autoSaveField` made on its first edit, which is
 * what gives it an Undo. Browser-only: never mutated during SSR.
 */

import { browser } from '$app/env';
import { SvelteMap } from 'svelte/reactivity';
import {
	autoSaveField,
	type AutoSaveField,
	type SaveStatus
} from '#lib/components/auto-save.svelte.ts';
import {
	BASE_LOCALE,
	editingLocales,
	translationKey,
	TRANSLATION_LOCALES
} from '#lib/resume-translations.ts';

interface TranslationRow {
	entity_type: string;
	entity_id: number;
	field: string;
	locale: string;
	value: string;
}

const SAVE_DEBOUNCE_MS = 600;

class TranslationStore {
	/** Language shown across all inline fields; "en" edits the base columns. */
	activeLocale = $state(BASE_LOCALE);
	/**
	 * The languages a field shows a tab for, base first (`editingLocales`).
	 * Only the base until the load says otherwise, so a page never flashes
	 * five tabs and then takes three away.
	 */
	languages = $state<string[]>([BASE_LOCALE]);
	/** `${entity}:${id}:${field}:${locale}` → translated value, as the server holds it. */
	values = $state<Record<string, string>>({});
	/** The ones edited on this page, same key space as `values`. */
	#fields = new SvelteMap<string, AutoSaveField<string>>();
	loaded = $state(false);

	#loadPromise: Promise<void> | null = null;

	#key(entity: string, id: number, field: string, locale: string): string {
		return `${translationKey(entity, id, field)}:${locale}`;
	}

	/** Fetch the profile's overlays once; subsequent calls reuse the promise. */
	ensureLoaded(): Promise<void> {
		if (!browser || this.loaded) return Promise.resolve();
		if (!this.#loadPromise) {
			this.#loadPromise = (async () => {
				try {
					const res = await fetch('/api/translations');
					if (res.ok) {
						const data = await res.json();
						const map: Record<string, string> = {};
						for (const r of (data.translations ?? []) as TranslationRow[]) {
							map[`${translationKey(r.entity_type, r.entity_id, r.field)}:${r.locale}`] = r.value;
						}
						this.values = map;
						for (const [key, field] of this.#fields) {
							const now = map[key] ?? '';
							if (!field.dirty && field.saved.trim() !== now) field.reset(now);
						}
						if (Array.isArray(data.languages)) this.languages = editingLocales(data.languages, []);
						if (!this.languages.includes(this.activeLocale)) this.activeLocale = BASE_LOCALE;
					}
				} finally {
					this.loaded = true;
				}
			})();
		}
		return this.#loadPromise;
	}

	setActive(locale: string): void {
		this.activeLocale = locale;
	}

	/**
	 * Choose the languages the fields show, and save the choice. Shown at once;
	 * put back if the save fails. A tab being hidden while it is the one in
	 * use falls back to the base, which every field has.
	 */
	async setLanguages(codes: string[]): Promise<boolean> {
		const previous = this.languages;
		this.languages = editingLocales(codes, []);
		if (!this.languages.includes(this.activeLocale)) this.activeLocale = BASE_LOCALE;
		try {
			const res = await fetch('/api/translations/languages', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ languages: this.languages })
			});
			if (res.ok) return true;
		} catch {
			// fall through to the rollback
		}
		this.languages = previous;
		return false;
	}

	/** Show a language's tab if it is not shown yet (after translating into it, say). */
	async showLanguage(code: string): Promise<void> {
		if (!this.languages.includes(code)) await this.setLanguages([...this.languages, code]);
	}

	/** Re-fetch all overlays (e.g. after a bulk auto-translate wrote many rows). */
	async reload(): Promise<void> {
		this.loaded = false;
		this.#loadPromise = null;
		await this.ensureLoaded();
	}

	get(entity: string, id: number, field: string, locale = this.activeLocale): string {
		const k = this.#key(entity, id, field, locale);
		return this.#fields.get(k)?.value ?? this.values[k] ?? '';
	}

	/** How saving a translation goes, once it was edited on this page. */
	saveOf(
		entity: string,
		id: number,
		field: string,
		locale = this.activeLocale
	): SaveStatus | undefined {
		return this.#fields.get(this.#key(entity, id, field, locale));
	}

	/** Update a translation locally and schedule a debounced save. */
	edit(entity: string, id: number, field: string, value: string, locale = this.activeLocale): void {
		const k = this.#key(entity, id, field, locale);
		let saver = this.#fields.get(k);
		if (!saver) {
			saver = autoSaveField({
				initial: this.values[k] ?? '',
				debounceMs: SAVE_DEBOUNCE_MS,
				save: async (next) => {
					const res = await fetch('/api/translations', {
						method: 'PUT',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ entity, id, field, locale, value: next })
					});
					if (!res.ok) throw new Error('Save failed');
					this.values[k] = next;
				},
				// The field left the page while this was on its way.
				onSaved: () => {
					if (this.#fields.get(k)?.away) this.#drop(k);
				}
			});
			this.#fields.set(k, saver);
		}
		saver.away = false;
		saver.set(value);
	}

	/** Save immediately (e.g. on blur), cancelling any pending debounce. */
	flush(entity: string, id: number, field: string, locale = this.activeLocale): void {
		this.#fields.get(this.#key(entity, id, field, locale))?.flush();
	}

	#drop(k: string): void {
		this.#fields.get(k)?.destroy();
		this.#fields.delete(k);
	}

	/** The field is on the page, and with it what could not be saved before it left. */
	claim(entity: string, id: number, field: string): void {
		for (const locale of TRANSLATION_LOCALES) {
			const saver = this.#fields.get(this.#key(entity, id, field, locale));
			if (saver) saver.away = false;
		}
	}

	/**
	 * The field left the page, and its Undo with it. What is still unsaved goes
	 * out first; a translation that could not be saved stays, with its Retry.
	 */
	release(entity: string, id: number, field: string): void {
		for (const locale of TRANSLATION_LOCALES) {
			const k = this.#key(entity, id, field, locale);
			const saver = this.#fields.get(k);
			if (!saver) continue;
			saver.flush();
			if (saver.status === 'saving' || saver.status === 'error') saver.away = true;
			else this.#drop(k);
		}
	}
}

export const translations = new TranslationStore();
