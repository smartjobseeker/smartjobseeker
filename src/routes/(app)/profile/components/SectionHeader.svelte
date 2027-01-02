<script lang="ts">
	/*
	 * backHref is the caller's route, resolved where it is known.
	 * This component only renders what it is handed, so the rule has nothing
	 * to check.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faPlus } from '@fortawesome/free-solid-svg-icons';
	import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		icon?: IconDefinition;
		backHref?: string;
		backLabel?: string;
		showAddButton?: boolean;
		addLabel?: string;
		onAdd?: () => void;
		actions?: Snippet;
		/** A short chip beside the title, for what the whole page applies to. */
		badge?: string;
	}

	let {
		title,
		icon,
		backHref,
		backLabel = 'Back',
		showAddButton = false,
		addLabel = 'Add New',
		onAdd,
		actions,
		badge
	}: Props = $props();
</script>

<div class="mb-6">
	{#if backHref}
		<div class="mb-4">
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href={backHref}
				class="flex items-center gap-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
			>
				<FontAwesomeIcon icon={faArrowLeft} class="h-4 w-4" />
				<span class="text-sm">{backLabel}</span>
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</div>
	{/if}
	<div class="flex items-center justify-between">
		<div class="flex items-center gap-3">
			{#if icon}
				<div
					class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--dash-bg)]"
				>
					<FontAwesomeIcon {icon} class="h-6 w-6 text-[var(--dash-text-muted)]" />
				</div>
			{/if}
			<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
				<h1 class="text-2xl font-bold text-[var(--dash-text)]">{title}</h1>
				{#if badge}
					<span
						class="rounded-full border border-[var(--dash-border)] px-2.5 py-1 text-sm text-[var(--dash-text)]"
					>
						{badge}
					</span>
				{/if}
			</div>
		</div>

		{#if actions || showAddButton}
			<div class="flex items-center gap-2">
				{#if actions}
					{@render actions()}
				{/if}
				{#if showAddButton}
					<button
						type="button"
						onclick={onAdd}
						aria-label={addLabel}
						class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-primary)] p-3 text-white transition-colors hover:bg-[var(--dash-primary-hover)] sm:px-4 sm:py-2"
					>
						<FontAwesomeIcon icon={faPlus} class="h-5 w-5 sm:h-4 sm:w-4" />
						<span class="hidden sm:inline">{addLabel}</span>
					</button>
				{/if}
			</div>
		{/if}
	</div>
</div>
