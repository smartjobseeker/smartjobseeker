<script lang="ts">
	/**
	 * A project's achievements card: the points under a side project or a role's
	 * project, each saved as it is typed.
	 *
	 * Shared by both project editors, which grew apart while each had its own
	 * copy (planning/ROLE-PROJECT-PARITY.md). The rows save through `sectionRows`
	 * and `/api/profile-section/…`, one at a time; removing one asks first unless
	 * it is empty, since an achievement is a sentence nothing can retype for the
	 * applicant.
	 *
	 * `add` is for text that arrives from elsewhere on the page (a drafted
	 * achievement), and `first` is what a featured card falls back to.
	 */
	import { untrack } from 'svelte';
	import AchievementsList, { type AchievementItem } from '#lib/components/AchievementsList.svelte';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import { sectionRows } from '#lib/components/section-rows.svelte.ts';
	import Card from '../../components/Card.svelte';
	import ConfirmModal from './ConfirmModal.svelte';

	interface Props {
		resource: 'side_project_achievement' | 'work_experience_project_achievement';
		parentKey: 'side_project_id' | 'work_experience_project_id';
		parentId: number;
		profileId: number;
		/** The rows as loaded, read once: the card owns them from then on. */
		initial: { id: number; description: string | null }[];
		onChanged?: () => void;
	}

	let { resource, parentKey, parentId, profileId, initial, onChanged }: Props = $props();

	// Seeded once, at mount, on purpose: the store owns the rows from then on,
	// and a page whose project changes under it mounts this again.
	const seed = untrack(() => ({ resource, parentKey, parentId, profileId, initial }));
	const store = sectionRows({
		...seed,
		toData: (a: { description: string | null }) => ({ description: a.description ?? '' }),
		blank: () => ({ description: '' }),
		toBody: (v: { description: string }) => ({ description: v.description.trim() }),
		canCreate: (v: { description: string }) => v.description.trim().length > 0,
		onChanged: () => onChanged?.()
	});

	/**
	 * What the list renders, kept in step with the store.
	 *
	 * The list owns an array and reports by index; the store owns the saves.
	 * Achievements can be reordered, so their entries carry a `key` and are
	 * matched by it.
	 */
	let items = $state<AchievementItem[]>(
		store.rows.map((row) => ({
			key: row.key,
			id: row.id ?? undefined,
			description: row.data.description,
			tags: null
		}))
	);
	let confirming = $state<number | null>(null);
	let lastAdded = $state<number | null>(null);
	let error = $state<string | null>(null);

	/**
	 * Store → list: ids arrive late for a row that started as a draft, and
	 * translations need them; text can change under the list's feet when an
	 * Undo reverts the row through the store. The list's own edits go the other
	 * way, through `change`, before this runs.
	 */
	$effect(() => {
		const rows = new Map(store.rows.map((row) => [row.key, row]));
		let changed = false;
		const next = items.map((item) => {
			const row = item.key === undefined ? undefined : rows.get(item.key);
			if (!row) return item;
			const id = row.id ?? undefined;
			const description = row.data.description;
			if (id === item.id && description === item.description) return item;
			changed = true;
			return { ...item, id, description };
		});
		if (changed) items = next;
	});

	function rowOf(key: number | undefined) {
		return key === undefined ? undefined : store.rows.find((r) => r.key === key);
	}

	/** Add an achievement written elsewhere on the page, saved like a typed one. */
	export function add(description: string) {
		const row = store.add();
		items = [...items, { key: row.key, description, tags: null }];
		store.update(row, { description });
	}

	/** The first achievement's text, for a featured card's fallback line. */
	export function first(): string {
		return store.rows[0]?.data.description ?? '';
	}

	function addEmpty() {
		const row = store.add();
		items = [...items, { key: row.key, description: '', tags: null }];
		lastAdded = items.length - 1;
	}

	function change(_index: number, item: AchievementItem) {
		const row = rowOf(item.key);
		if (row) store.update(row, { description: item.description });
	}

	function flush(index: number) {
		rowOf(items[index]?.key)?.field.flush();
	}

	function remove(index: number) {
		if (!items[index]?.description.trim()) {
			void drop(index);
			return;
		}
		confirming = index;
	}

	async function drop(index: number) {
		const row = rowOf(items[index]?.key);
		try {
			if (row) await store.remove(row);
			items = items.filter((_, i) => i !== index);
			if (lastAdded === index) lastAdded = null;
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not delete that achievement';
		}
	}

	async function confirmRemove() {
		const index = confirming;
		confirming = null;
		if (index !== null) await drop(index);
	}

	/** The list has already written the new order; turn it into one call. */
	async function saveReorder() {
		lastAdded = null;
		try {
			await store.reorder(items.map((item) => rowOf(item.key)).filter((row) => row !== undefined));
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not save that order';
		}
	}
</script>

<Card padding="lg">
	<div class="mb-4 flex items-center gap-3">
		<h2 class="text-lg font-semibold text-[var(--dash-text)]">Achievements</h2>
		<AutoSaveIndicator field={store.summary} idleLabel="Saves as you type" />
	</div>

	<AchievementsList
		bind:achievements={items}
		lastAddedIndex={lastAdded}
		entity={resource}
		onAdd={addEmpty}
		onRemove={remove}
		onItemChange={change}
		onItemBlur={flush}
		statusFor={(item) => rowOf(item.key)?.field}
		onReorderSave={saveReorder}
		onFocused={() => (lastAdded = null)}
	/>
	{#if error}
		<p class="mt-3 text-sm text-[var(--dash-error)]">{error}</p>
	{/if}
</Card>

<ConfirmModal
	isOpen={confirming !== null}
	title="Delete achievement"
	message={`Delete “${(confirming !== null && items[confirming]?.description) || ''}”? This cannot be undone.`}
	confirmLabel="Delete"
	onCancel={() => (confirming = null)}
	onConfirm={confirmRemove}
/>
