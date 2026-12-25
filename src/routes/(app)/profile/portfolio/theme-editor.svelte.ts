/**
 * The theme editor of the portfolio page: which theme is open, what its form
 * holds until it is saved, and filling an image slot from the media library.
 *
 * `themes` reads the page's own data, so a save shows what was stored.
 */
import { deserialize } from '$app/forms';
import { refreshAll } from '$app/navigation';
import { SvelteSet } from 'svelte/reactivity';
import type { Crop, ThemeMediaSlot } from '#lib/media-library.ts';
import {
	defaultSections,
	themeLayout,
	themeSections,
	type PortfolioLayout,
	type PortfolioSection
} from '#lib/portfolio-themes.ts';
import type { PageData } from './$types';

export type Theme = PageData['themes'][number];
export type ThemeEditor = ReturnType<typeof themeEditor>;

const DEFAULT_ACCENT = '#2563eb';

export function themeEditor(themes: () => Theme[]) {
	let editingId = $state<number | null>(null);

	/**
	 * The editor's state while it is open.
	 *
	 * Keyed by theme so opening a second editor does not inherit the first
	 * theme's order, and seeded from the stored config through the same
	 * `themeSections` the renderer will use — an editor that disagreed with the
	 * renderer about the default would show an order the site does not have.
	 *
	 * These are the authority for what the form submits, which is why every
	 * form here suppresses the reset that `use:enhance` does by default (see
	 * `keepState`). Svelte sets `checked` and `value` as DOM *properties*, so a
	 * `form.reset()` restores the HTML defaults instead: every checkbox
	 * unticked and a colour input at #000000. That is invisible on screen for
	 * one beat and then real — the next save writes `sections: []` and a black
	 * accent over the theme the person had just saved.
	 */
	const orderDraft = $state<Record<number, PortfolioSection[]>>({});
	const enabledDraft = $state<Record<number, SvelteSet<PortfolioSection>>>({});
	const accentDraft = $state<Record<number, string>>({});
	const layoutDraft = $state<Record<number, PortfolioLayout>>({});

	function openEditor(theme: Theme) {
		if (editingId === theme.id) {
			editingId = null;
			return;
		}
		editingId = theme.id;
		seed(theme);
	}

	/** Load one theme's stored design into the editor's state. */
	function seed(theme: Theme) {
		const order = themeSections(theme.config);
		// The theme's own sections first, then the layout's others unticked, so
		// a section left out once (or added to the app since, as Selected work
		// was) can be ticked back on. Saving stores only the ticked ones.
		const rest = defaultSections(themeLayout(theme.config)).filter((s) => !order.includes(s));
		orderDraft[theme.id] = [...order, ...rest];
		// A theme that names its sections has opted the rest out; one that names
		// none shows them all, which is what `themeSections` already returns.
		enabledDraft[theme.id] = new SvelteSet(theme.config.sections ?? order);
		accentDraft[theme.id] = theme.config.accent ?? DEFAULT_ACCENT;
		layoutDraft[theme.id] = themeLayout(theme.config);
	}

	/**
	 * Switch the editor to another layout. A theme that never chose its
	 * sections follows the layout's default order, so the list re-seeds to the
	 * new one; a theme that chose keeps its choice.
	 */
	function changeLayout(theme: Theme, layout: PortfolioLayout) {
		layoutDraft[theme.id] = layout;
		if (!theme.config.sections) {
			const order = [...defaultSections(layout)];
			orderDraft[theme.id] = order;
			enabledDraft[theme.id] = new SvelteSet(order);
		}
	}

	function move(themeId: number, index: number, delta: number) {
		const order = [...(orderDraft[themeId] ?? [])];
		const target = index + delta;
		if (target < 0 || target >= order.length) return;
		[order[index], order[target]] = [order[target], order[index]];
		orderDraft[themeId] = order;
	}

	// SvelteSet is reactive in place, so this mutates rather than reassigning —
	// a plain Set inside $state tracks neither, which is why this used to have
	// to replace the whole object to repaint a single checkbox.
	function toggle(themeId: number, section: PortfolioSection) {
		const set = enabledDraft[themeId];
		if (!set) return;
		if (set.has(section)) set.delete(section);
		else set.add(section);
	}

	/**
	 * Submit without letting SvelteKit reset the form afterwards, and re-seed
	 * the editor from what came back so it shows what was actually stored.
	 */
	function keepState(themeId: number) {
		return async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => {
			await update({ reset: false });
			const fresh = themes().find((t) => t.id === themeId);
			if (fresh && editingId === themeId) seed(fresh);
		};
	}

	/**
	 * Fill a slot from the library. Posted to the page's own action rather than
	 * a separate endpoint, so the ownership checks the other image actions make
	 * are the same code.
	 */
	async function pickAsset(
		themeId: number,
		slot: ThemeMediaSlot,
		itemId: number,
		crop: Crop | null
	) {
		const body = new FormData();
		body.set('themeId', String(themeId));
		body.set('slot', slot);
		body.set('itemId', String(itemId));
		if (crop) body.set('crop', JSON.stringify(crop));
		const response = await fetch('?/pickAsset', {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		});
		const result = deserialize(await response.text());
		if (result.type === 'failure') {
			throw new Error(
				String(
					(result.data as { error?: string } | undefined)?.error ?? 'Could not use that picture'
				)
			);
		}
		if (result.type === 'error') throw new Error('Could not use that picture');
		await refreshAll();
		const fresh = themes().find((t) => t.id === themeId);
		if (fresh && editingId === themeId) seed(fresh);
	}

	return {
		/** The theme whose editor is open, if any. */
		get editingId() {
			return editingId;
		},
		orderDraft,
		enabledDraft,
		accentDraft,
		layoutDraft,
		openEditor,
		changeLayout,
		move,
		toggle,
		keepState,
		pickAsset
	};
}
