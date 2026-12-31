<script lang="ts">
	// One folded row of an import task's page: its name, what it is on in a few
	// words, and the controls once it is opened. The task remembers which are open.
	import { tick, untrack, type Snippet } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faChevronDown, faChevronUp } from '@fortawesome/free-solid-svg-icons';

	let {
		section,
		title,
		summary = null,
		warn = false,
		taskId,
		uiPreferences,
		children
	}: {
		/** Its name in the task's `ui_preferences`. */
		section: string;
		title: string;
		summary?: string | null;
		/** The summary names something to look at. */
		warn?: boolean;
		taskId: number;
		uiPreferences: Record<string, unknown>;
		children: Snippet;
	} = $props();

	const uid = $props.id();
	const key = $derived(`task_sections_${section}`);

	// Read once: from here on the reader opens and closes it, and the page mounts
	// a fresh one per task.
	let open = $state(untrack(() => Boolean(uiPreferences[key])));
	// Closed again, the controls stay mounted: some hold text that is not saved yet.
	let opened = $state(untrack(() => open));

	function toggle() {
		open = !open;
		if (open) opened = true;
		fetch(`/api/import-tasks/${taskId}/ui-preferences`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ [key]: open })
		}).catch(() => {});
	}

	/** Opens it, and resolves once its controls are on the page. */
	export async function show() {
		open = true;
		opened = true;
		await tick();
	}
</script>

<div>
	<button
		type="button"
		onclick={toggle}
		aria-expanded={open}
		aria-controls="{uid}-body"
		class="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors sm:px-6 [div:first-child>&]:rounded-t-[7px] {open
			? 'border-b border-[var(--dash-border)] bg-[var(--dash-bg-hover)]'
			: 'hover:bg-[var(--dash-bg)]'}"
	>
		<span class="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-4">
			<span class="block text-sm font-medium text-[var(--dash-text)] sm:w-36 sm:shrink-0">
				{title}
			</span>
			{#if summary}
				<span
					class="block min-w-0 truncate text-sm {warn
						? 'text-[var(--dash-warning)]'
						: 'text-[var(--dash-text-secondary)]'}"
				>
					{summary}
				</span>
			{/if}
		</span>
		<!-- Open, the row is the top of what is under it, and says how to fold that away. -->
		<span
			class="flex shrink-0 items-center gap-1.5 text-xs {open
				? 'text-[var(--dash-text-secondary)]'
				: 'text-[var(--dash-text-muted)]'}"
			aria-hidden="true"
		>
			{#if open}
				Hide
				<FontAwesomeIcon icon={faChevronUp} class="h-3 w-3" />
			{:else}
				<FontAwesomeIcon icon={faChevronDown} class="h-3 w-3" />
			{/if}
		</span>
	</button>
	<div id="{uid}-body" hidden={!open}>
		{#if opened}
			<div class="px-4 pt-4 pb-5 sm:px-6">
				{@render children()}
			</div>
		{/if}
	</div>
</div>
