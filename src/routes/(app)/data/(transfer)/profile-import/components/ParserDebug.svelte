<script lang="ts">
	/**
	 * For admins: what the parser found in the uploaded document.
	 */
	import { page } from '$app/state';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faBug, faChevronDown, faChevronRight } from '@fortawesome/free-solid-svg-icons';
	import type { ResumeData } from '#lib/server/resume/types.ts';
	import type { ParsedSection } from './parsed-sections';
	import Card from '../../../../components/Card.svelte';

	let {
		incomingData,
		debugSections,
		isPartial
	}: { incomingData: ResumeData; debugSections: ParsedSection[]; isPartial: boolean } = $props();

	// Admin debug panel (also visible when impersonating another user)
	const isAdmin = $derived(
		(page.data.user as { is_admin?: boolean })?.is_admin || !!page.data.adminUser
	);
	let debugOpen = $state(false);
</script>

<!-- Admin debug panel -->
{#if isAdmin}
	<Card padding="responsive">
		<button
			type="button"
			onclick={() => (debugOpen = !debugOpen)}
			class="flex w-full items-center gap-2 text-left text-sm font-medium text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
		>
			<FontAwesomeIcon icon={faBug} class="h-3.5 w-3.5" />
			Parser Debug Info
			<FontAwesomeIcon icon={debugOpen ? faChevronDown : faChevronRight} class="ml-auto h-3 w-3" />
		</button>
		{#if debugOpen}
			<div class="mt-3 space-y-3">
				<!-- Detection -->
				<div class="flex items-center gap-2">
					<span class="text-xs font-medium text-[var(--dash-text-secondary)]">
						Document type:
					</span>
					<span
						class="rounded px-2 py-0.5 text-xs {isPartial
							? 'border border-[var(--dash-warning-border)] bg-[var(--dash-warning-light)] text-[var(--dash-warning)]'
							: 'border border-[var(--dash-success)]/30 bg-[var(--dash-success-light)] text-[var(--dash-success)]'}"
					>
						{isPartial ? 'Partial' : 'Full'}
					</span>
				</div>

				<!-- Section presence -->
				<div>
					<p class="mb-1.5 text-xs font-medium text-[var(--dash-text-secondary)]">
						Parsed sections:
					</p>
					<div class="flex flex-wrap gap-1.5">
						{#each debugSections as section (section.name)}
							{#if section.name === 'Basics'}
								<span
									class="rounded border px-2 py-0.5 text-xs {(section.fields ?? 0) > 1
										? 'border-[var(--dash-success)]/30 bg-[var(--dash-success-light)] text-[var(--dash-success)]'
										: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text-muted)]'}"
								>
									{section.name}: {section.fields}/{section.total} fields
								</span>
							{:else}
								<span
									class="rounded border px-2 py-0.5 text-xs {section.present &&
									(section.count ?? 0) > 0
										? 'border-[var(--dash-success)]/30 bg-[var(--dash-success-light)] text-[var(--dash-success)]'
										: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text-muted)]'}"
								>
									{section.name}: {section.present ? section.count : 'absent'}
								</span>
							{/if}
						{/each}
					</div>
				</div>

				<!-- Raw JSON -->
				<details class="text-xs">
					<summary
						class="cursor-pointer text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]"
					>
						Raw parsed data
					</summary>
					<pre
						class="mt-1.5 max-h-80 overflow-x-auto overflow-y-auto rounded-lg bg-[var(--dash-bg)] p-3 text-[10px] text-[var(--dash-text-secondary)]">{JSON.stringify(
							incomingData,
							null,
							2
						)}</pre>
				</details>
			</div>
		{/if}
	</Card>
{/if}
