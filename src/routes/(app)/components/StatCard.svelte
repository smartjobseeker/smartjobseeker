<script lang="ts">
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';
	import Card from './Card.svelte';

	interface Props {
		label: string;
		/** What the number counts, in full, on hover. */
		title?: string;
		value: string | number;
		icon: IconDefinition;
		color?: string;
		href?: string;
		highlight?: boolean;
	}

	// On a phone the tiles are two to a row, and the icon would leave the label
	// too little room to be read.
	let {
		label,
		title,
		value,
		icon,
		color = 'text-[var(--dash-text-muted)]',
		href,
		highlight = false
	}: Props = $props();
</script>

{#if href}
	<!-- The href is the caller's route, already resolved there. This component
	     only renders what it is handed, so there is nothing to resolve here. -->
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
	<a {href} {title} class="group block">
		<Card padding="sm" class="h-full">
			<div class="flex items-center justify-between gap-2.5">
				<div class="min-w-0">
					<div class="flex items-center gap-1.5">
						<p class="text-lg font-semibold text-[var(--dash-text)]">
							{value}
						</p>
						{#if highlight}
							<span class="h-2 w-2 animate-pulse rounded-full bg-blue-500"></span>
						{/if}
					</div>
					<p
						class="text-xs text-[var(--dash-text-secondary)] transition-colors group-hover:text-[var(--dash-primary)]"
					>
						{label}
					</p>
				</div>
				<div
					class="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--dash-bg)] transition-colors group-hover:bg-[var(--dash-border)] sm:flex"
				>
					<FontAwesomeIcon {icon} class="h-4 w-4 {color}" />
				</div>
			</div>
		</Card>
	</a>
{:else}
	<Card padding="sm" class="h-full">
		<div class="flex items-center justify-between gap-2.5">
			<div class="min-w-0">
				<div class="flex items-center gap-1.5">
					<p class="text-lg font-semibold text-[var(--dash-text)]">
						{value}
					</p>
					{#if highlight}
						<span class="h-2 w-2 animate-pulse rounded-full bg-blue-500"></span>
					{/if}
				</div>
				<p class="text-xs text-[var(--dash-text-secondary)]">
					{label}
				</p>
			</div>
			<div
				class="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--dash-bg)] sm:flex"
			>
				<FontAwesomeIcon {icon} class="h-4 w-4 {color}" />
			</div>
		</div>
	</Card>
{/if}
