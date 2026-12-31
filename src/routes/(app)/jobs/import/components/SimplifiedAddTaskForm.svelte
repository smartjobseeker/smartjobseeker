<script lang="ts">
	/**
	 * Adds import tasks: what to search for, and the job boards to search it on,
	 * with a task for each. The places and filters come from the match settings
	 * (`lib/server/import-tasks/quick-task.ts`). One task opens its own page, where
	 * Start is; with more of them the list does.
	 *
	 * The boards whose jobs we store say how many the keywords find, as they are
	 * typed.
	 */
	import { tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { goto, refreshAll } from '$app/navigation';
	import Spinner from '#lib/components/Spinner.svelte';
	import { track } from '#lib/tools/analytics.ts';
	import SitePicker, {
		sameSearch,
		type PickerTask,
		type SiteCount,
		type SitePlatform
	} from './SitePicker.svelte';

	interface Props {
		profileId: number;
		platforms: SitePlatform[];
		/** This profile's import tasks, newest first. */
		tasks?: PickerTask[];
		/** What the search starts with, and the places and filters that come with it. */
		suggested?: { keywords: string; fromPreferences: string | null };
		/** Whether a site that is not in the list may be added. Not in a demo. */
		allowCustom?: boolean;
		onCancel: () => void;
		/** More than one task was made. */
		onAdded: (taskIds: number[]) => void;
	}

	let {
		profileId,
		platforms,
		tasks = [],
		suggested = { keywords: '', fromPreferences: null },
		allowCustom = true,
		onCancel,
		onAdded
	}: Props = $props();

	/** Long enough that half a word is not counted while they type. */
	const WAIT_MS = 400;

	let formEl = $state<HTMLFormElement | null>(null);
	let keywords = $state(untrack(() => suggested.keywords));
	const picked = new SvelteSet<number>();
	/** The address being added, which goes by itself. */
	let address = $state<string | null>(null);
	let adding = $state(false);

	const search = $derived(keywords.trim());
	const hasFeeds = $derived(platforms.some((p) => p.fetch_mode === 'feed'));

	/** What was counted, with the keywords it is about. */
	let counted = $state<{ search: string; counts: Record<number, SiteCount> } | null>(null);
	const counts = $derived(counted?.search === search ? counted.counts : null);
	let countFailed = $state(false);

	$effect(() => {
		if (!hasFeeds) return;
		const asked = search;
		const abort = new AbortController();
		const timer = setTimeout(
			async () => {
				try {
					const res = await fetch(
						`/api/profile/${profileId}/search-preview?keywords=${encodeURIComponent(asked)}`,
						{ signal: abort.signal }
					);
					if (!res.ok) throw new Error(`Counting failed (${res.status})`);
					counted = { search: asked, counts: (await res.json()).counts };
					countFailed = false;
				} catch {
					// The boards can be picked without their counts.
					if (!abort.signal.aborted) countFailed = true;
				}
			},
			untrack(() => counted) ? WAIT_MS : 0
		);
		return () => {
			clearTimeout(timer);
			abort.abort();
		};
	});

	/** A board can have this search already, once the keywords change after it was picked. */
	const toAdd = $derived(
		[...picked].filter(
			(id) => !tasks.some((task) => task.platform_id === id && sameSearch(task.search_term, search))
		)
	);
	const searchesEverything = $derived(
		!search &&
			platforms.some((p) => toAdd.includes(p.id) && (p.search_page_url || p.fetch_mode === 'feed'))
	);

	function toggle(id: number) {
		if (!picked.delete(id)) picked.add(id);
	}

	async function addAddress(site: string) {
		if (adding) return;
		address = site;
		// The hidden field has to hold the site before the form is sent.
		await tick();
		formEl?.requestSubmit();
	}

	/** Someone asked to add an import, so the search can be typed straight away. */
	function focusKeywords(node: HTMLElement) {
		node.querySelector<HTMLInputElement>('#add-keywords')?.focus();
	}
</script>

<form
	bind:this={formEl}
	method="POST"
	action="?/create"
	class="rounded-lg border border-[var(--dash-primary)] bg-[var(--dash-card)]"
	use:focusKeywords
	use:enhance={() => {
		adding = true;
		return async ({ result, update }) => {
			if (result.type === 'success' && result.data && Array.isArray(result.data.taskIds)) {
				const taskIds = result.data.taskIds as number[];
				taskIds.forEach(() => track('search_task_created'));
				if (taskIds.length === 1) {
					await goto(resolve('/(app)/jobs/import/tasks/[id]', { id: String(taskIds[0]) }));
				} else {
					await refreshAll();
					onAdded(taskIds);
				}
				return;
			}
			adding = false;
			address = null;
			// Without this `form` never updates and the page's error banner stays
			// empty. `reset: false` keeps what they typed.
			await update({ reset: false });
			// Some may have been added before it went wrong.
			await refreshAll();
		};
	}}
>
	<div class="space-y-6 p-4 sm:p-5">
		<div>
			<div class="mb-2 flex items-start justify-between gap-3">
				<h3 class="text-lg font-semibold text-[var(--dash-text)]">
					<label for="add-keywords">What are you looking for?</label>
				</h3>
				<button
					type="button"
					onclick={onCancel}
					class="shrink-0 text-sm text-[var(--dash-text-secondary)] hover:underline"
				>
					Cancel
				</button>
			</div>
			<input
				id="add-keywords"
				name="keywords"
				type="text"
				autocomplete="off"
				maxlength="200"
				placeholder="e.g. python developer"
				bind:value={keywords}
				onkeydown={(event) => {
					// Nothing is picked yet when they press Enter here.
					if (event.key === 'Enter') event.preventDefault();
				}}
				class="w-full rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1.5 text-sm text-[var(--dash-text)]"
			/>
			<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
				A job title works best. One skill alone finds every job that mentions it.
				{#if suggested.fromPreferences}
					From your <a href={resolve('/(app)/jobs/import/config')} class="underline">
						Job Preferences
					</a>: {suggested.fromPreferences}.
				{/if}
			</p>
		</div>

		<SitePicker
			id="add-platform"
			{platforms}
			{tasks}
			{allowCustom}
			{picked}
			{search}
			{counts}
			counting={hasFeeds && !counts && !countFailed}
			disabled={adding}
			addingAddress={adding && !!address}
			onToggle={toggle}
			onAddAddress={addAddress}
		/>
	</div>

	{#if address}
		<input type="hidden" name="address" value={address} />
	{:else}
		{#each toAdd as id (id)}
			<input type="hidden" name="platform_id" value={id} />
		{/each}
	{/if}

	{#if toAdd.length > 0}
		<div
			class="sticky bottom-0 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-b-lg border-t border-[var(--dash-border)] bg-[var(--dash-card)] px-4 py-3 sm:px-5"
		>
			<button
				type="submit"
				disabled={adding}
				class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
			>
				{#if adding && !address}<Spinner size="w-4 h-4" />{/if}
				{toAdd.length === 1 ? 'Add import' : `Add ${toAdd.length} imports`}
			</button>
			{#if searchesEverything}
				<p class="text-sm text-[var(--dash-warning)]">
					Without keywords you get everything the board lists.
				</p>
			{/if}
		</div>
	{/if}
</form>
