<script lang="ts">
	import { untrack } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faTags, faTimes, faPlus } from '@fortawesome/free-solid-svg-icons';
	import SectionSaveButton from '#lib/components/SectionSaveButton.svelte';
	import { remountOnAppliedChange } from '#lib/components/applied-change-editors.ts';
	import { arraysEqual, holdUnsavedEdit } from '#lib/components/auto-save.svelte.ts';
	import { asTagList } from '#lib/profile-visibility.ts';

	type SaveState = 'idle' | 'saving' | 'saved' | 'error';

	let {
		tags = $bindable([]),
		apiUrl,
		section,
		onSave,
		onSaved,
		embedded = false,
		stored
	}: {
		tags: string[];
		/** The PATCH that writes `tags`, unless `onSave` writes them instead. */
		apiUrl?: string;
		section?: string;
		/**
		 * Writes the tags through the caller's own save, for an editor whose row
		 * already has one (a role project's `sectionRows`). Rejects to fail.
		 */
		onSave?: (tags: string[]) => Promise<void>;
		/**
		 * Called after the tags are written. For a page whose copy of the entry
		 * came from a *layout* load, which SvelteKit keeps across a move between
		 * that layout's tabs — see `projectDetailDep`.
		 */
		onSaved?: () => void;
		/**
		 * Render as the last part of the caller's card, under a rule, rather
		 * than as a card of its own: for an editor whose card already says
		 * where the entry shows (FeaturedSwitch, ShowOnSwitches).
		 */
		embedded?: boolean;
		/**
		 * The row's `tags` as the page's `data` holds them now, for a caller whose
		 * `tags` is a copy seeded once. With it the picker follows an agent's
		 * change: the page is mounted again once `data` holds tags this picker
		 * has not saved. See `applied-change.svelte.ts`.
		 */
		stored?: unknown;
	} = $props();

	let savedTags = $state<string[]>([...tags]);
	if (untrack(() => stored) !== undefined) {
		remountOnAppliedChange(() => !arraysEqual(asTagList(stored), savedTags));
	}
	let saveState = $state<SaveState>('idle');
	let versionSlugs = $state<string[]>([]);
	let loaded = $state(false);

	const builtinTags = ['resume', 'cv'];

	let allSuggestions = $derived.by(() => {
		const all = [
			...builtinTags,
			...versionSlugs.filter((v) => !builtinTags.includes(v.toLowerCase()))
		];
		return all.filter((s) => !tags.some((t) => t.toLowerCase() === s.toLowerCase()));
	});

	let isDirty = $derived(JSON.stringify(tags) !== JSON.stringify(savedTags));
	// Picks not yet saved hold off a remount for an agent's change, which would
	// drop them: the page follows once they are saved or cancelled.
	holdUnsavedEdit(() => isDirty || saveState === 'saving');

	$effect(() => {
		if (!loaded) {
			loadVersions();
		}
	});

	async function loadVersions() {
		if (loaded) return;
		try {
			const res = await fetch('/api/profile-versions');
			if (res.ok) {
				versionSlugs = await res.json();
			}
		} catch {
			// ignore
		}
		loaded = true;
	}

	function removeTag(tag: string) {
		tags = tags.filter((t) => t !== tag);
	}

	function addTag(tag: string) {
		const trimmed = tag.trim();
		if (trimmed && !tags.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
			tags = [...tags, trimmed];
		}
	}

	function cancel() {
		tags = [...savedTags];
	}

	async function save() {
		saveState = 'saving';
		if (onSave) {
			try {
				await onSave([...tags]);
				savedTags = [...tags];
				saveState = 'saved';
				setTimeout(() => (saveState = 'idle'), 2000);
				onSaved?.();
			} catch {
				saveState = 'error';
				setTimeout(() => (saveState = 'idle'), 3000);
			}
			return;
		}
		if (!apiUrl) return;
		try {
			// `savedTags` is this component's copy of the server, taken when the page
			// loaded — so the tags it is about to write are written against a belief
			// that may be stale. Sending it makes the server refuse rather than
			// silently drop a tag added elsewhere. See `updateRow`'s `expected`.
			const body: Record<string, unknown> = {
				tags: tags.length > 0 ? tags : null,
				expected: { tags: savedTags.length > 0 ? savedTags : null }
			};
			if (section) {
				body.section = section;
			}
			const response = await fetch(apiUrl, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});

			if (response.ok) {
				savedTags = [...tags];
				saveState = 'saved';
				setTimeout(() => (saveState = 'idle'), 2000);
				onSaved?.();
			} else {
				saveState = 'error';
				setTimeout(() => (saveState = 'idle'), 3000);
			}
		} catch {
			saveState = 'error';
			setTimeout(() => (saveState = 'idle'), 3000);
		}
	}
</script>

{#if loaded && versionSlugs.length > 0}
	<div
		class={embedded
			? 'mt-5 border-t border-[var(--dash-border)] pt-5'
			: 'rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-6'}
	>
		{#if embedded}
			<h3 class="mb-1 text-sm font-semibold text-[var(--dash-text)]">Resume / CV versions</h3>
		{:else}
			<h2 class="mb-1 text-lg font-semibold text-[var(--dash-text)]">
				<FontAwesomeIcon icon={faTags} class="mr-1.5 h-4 w-4 text-[var(--dash-text-secondary)]" />
				Resume / CV Versions
			</h2>
		{/if}
		<p class="mb-3 text-sm text-[var(--dash-text-secondary)]">
			Control which versions of your CV or resume include this item. No tags means it appears in all
			versions.
		</p>

		<!-- Current tags -->
		{#if tags.length > 0}
			<div class="mb-3 flex flex-wrap gap-1.5">
				{#each tags as tag, i (i)}
					<button
						type="button"
						onclick={() => removeTag(tag)}
						class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--dash-primary)]/20 bg-[var(--dash-primary)]/10 px-2.5 py-1 text-xs text-[var(--dash-primary)] transition-colors hover:border-red-500/30 hover:bg-red-500/15 hover:text-red-500"
					>
						{tag}
						<FontAwesomeIcon icon={faTimes} class="h-2.5 w-2.5" />
					</button>
				{/each}
			</div>
		{:else}
			<p class="mb-3 text-sm text-[var(--dash-text-muted)] italic">All versions</p>
		{/if}

		<!-- Suggestions -->
		{#if allSuggestions.length > 0}
			<div class="mb-3 flex flex-wrap gap-1.5">
				{#each allSuggestions as suggestion, i (i)}
					<button
						type="button"
						onclick={() => addTag(suggestion)}
						class="inline-flex items-center gap-1 rounded-md border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2.5 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-primary)]/40 hover:text-[var(--dash-primary)]"
					>
						<FontAwesomeIcon icon={faPlus} class="h-2.5 w-2.5" />
						{suggestion}
					</button>
				{/each}
			</div>
		{/if}

		<!-- Save / Cancel -->
		<div class="flex items-center justify-end gap-2">
			{#if isDirty}
				<button
					type="button"
					onclick={cancel}
					class="rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				>
					Cancel
				</button>
			{/if}
			<SectionSaveButton state={saveState} onClick={save} disabled={!isDirty} />
		</div>
	</div>
{/if}
