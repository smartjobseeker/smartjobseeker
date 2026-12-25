<script lang="ts">
	// Staff only: throw away the scores of the jobs listed, so they are scored again.
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faEllipsisVertical, faSync } from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import ConfirmModal from '../../profile/components/ConfirmModal.svelte';

	let { clearMatchResult = $bindable() }: { clearMatchResult: { count: number } | null } = $props();

	let isClearingMatches = $state(false);
	let showClearMatchConfirm = $state(false);
	let clearMatchFormEl: HTMLFormElement | undefined = $state();
	let showAdvancedMenu = $state(false);
</script>

<form
	bind:this={clearMatchFormEl}
	method="POST"
	action="?/clearMatchData"
	use:enhance={() => {
		isClearingMatches = true;
		clearMatchResult = null;
		return async ({ result, update }) => {
			isClearingMatches = false;
			if (result.type === 'success' && result.data) {
				// A form action's data is Record<string, unknown>, so say what
				// this field is expected to be rather than casting the lot.
				const cleared = result.data.clearedCount;
				clearMatchResult = { count: typeof cleared === 'number' ? cleared : 0 };
			}
			await update();
		};
	}}
	class="hidden"
></form>
<div class="relative shrink-0">
	<button
		type="button"
		onclick={() => (showAdvancedMenu = !showAdvancedMenu)}
		class="rounded p-1.5 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
		title="Advanced actions"
	>
		<FontAwesomeIcon icon={faEllipsisVertical} class="h-3 w-3" />
	</button>
	{#if showAdvancedMenu}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="fixed inset-0 z-10"
			onclick={() => (showAdvancedMenu = false)}
			onkeydown={(e) => e.key === 'Escape' && (showAdvancedMenu = false)}
		></div>
		<div
			class="absolute top-full right-0 z-20 mt-1 min-w-[180px] rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
		>
			<button
				type="button"
				disabled={isClearingMatches}
				onclick={() => {
					showAdvancedMenu = false;
					showClearMatchConfirm = true;
				}}
				class="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-orange-600 transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-50"
			>
				{#if isClearingMatches}
					<Spinner size="w-3 h-3" />
					Clearing...
				{:else}
					<FontAwesomeIcon icon={faSync} class="h-3 w-3" />
					Clear score data
				{/if}
			</button>
		</div>
	{/if}
</div>

<ConfirmModal
	isOpen={showClearMatchConfirm}
	title="Clear Score Data"
	message="This will delete all score data for jobs matching your current filters. They will be re-scored in the next matcher cycle."
	confirmLabel="Clear Score Data"
	onCancel={() => (showClearMatchConfirm = false)}
	onConfirm={() => {
		showClearMatchConfirm = false;
		clearMatchFormEl?.requestSubmit();
	}}
/>
