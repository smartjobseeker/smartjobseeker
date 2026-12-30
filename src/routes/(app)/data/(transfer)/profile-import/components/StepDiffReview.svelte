<script lang="ts">
	/*
	 * goto(result.location) follows wherever the form action redirected to. The
	 * server chose that target; the client has no route id to resolve.
	 */
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faArrowLeft } from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import type { ResumeData } from '#lib/server/resume/types.ts';
	import { diffResumeData, countEnabledChanges, type ResumeDataDiff } from '#lib/resume-diff.ts';
	import DiffSections from './DiffSections.svelte';
	import DiffStats from './DiffStats.svelte';
	import ParserDebug from './ParserDebug.svelte';
	import { buildPayload } from './diff-payload';
	import { parsedSections } from './parsed-sections';
	import Card from '../../../../components/Card.svelte';

	interface Props {
		currentData: ResumeData;
		incomingData: ResumeData;
		isLoading: boolean;
		error: string | null;
		onBack: () => void;
		onLoadingChange: (loading: boolean) => void;
	}

	let { currentData, incomingData, isLoading, error, onBack, onLoadingChange }: Props = $props();

	// Compute the diff once, as the review opens: the checkboxes below edit this
	// copy, and the wizard mounts a new review for another upload.
	let diff = $state<ResumeDataDiff>(untrack(() => diffResumeData(currentData, incomingData)));

	let showUnchanged = $state(false);
	const enabledCount = $derived(countEnabledChanges(diff));

	function selectAll() {
		for (const f of diff.basics) {
			if (f.changed) f.enabled = true;
		}
		for (const section of [
			diff.work,
			diff.education,
			diff.languages,
			diff.projects,
			diff.certificates,
			diff.references
		]) {
			for (const item of section) {
				if (item.type !== 'unchanged') item.enabled = true;
			}
		}
		for (const cat of diff.skills) {
			if (cat.type !== 'unchanged') {
				cat.enabled = true;
				for (const sd of cat.skillDiffs ?? []) {
					if (sd.type !== 'unchanged') sd.enabled = true;
				}
			}
		}
		// Trigger reactivity
		diff = diff;
	}

	function deselectAll() {
		for (const f of diff.basics) f.enabled = false;
		for (const section of [
			diff.work,
			diff.education,
			diff.languages,
			diff.projects,
			diff.certificates,
			diff.references
		]) {
			for (const item of section) item.enabled = false;
		}
		for (const cat of diff.skills) {
			cat.enabled = false;
			for (const sd of cat.skillDiffs ?? []) sd.enabled = false;
		}
		diff = diff;
	}

	const debugSections = $derived(parsedSections(incomingData));

	const isPartial = $derived(
		debugSections.filter((s) => s.name !== 'Basics' && s.present && (s.count ?? 0) > 0).length <= 2
	);
</script>

<div class="space-y-4">
	<!-- Summary bar -->
	<Card padding="responsive">
		<div
			class="mb-4 rounded-lg border border-[var(--dash-primary)]/20 bg-[var(--dash-primary)]/10 px-4 py-3"
		>
			<p class="text-sm text-[var(--dash-text)]">
				Review the differences between your current profile and the imported data. Toggle individual
				changes on or off, then click <strong>Apply Changes</strong> to update your profile.
			</p>
		</div>

		<!-- Stats grid -->
		<DiffStats stats={diff.stats} />

		<!-- Global controls -->
		<div class="mt-4 flex items-center justify-between">
			<div class="flex items-center gap-2">
				<button
					type="button"
					onclick={selectAll}
					class="rounded border border-[var(--dash-border)] px-2.5 py-1 text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				>
					Select All
				</button>
				<button
					type="button"
					onclick={deselectAll}
					class="rounded border border-[var(--dash-border)] px-2.5 py-1 text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				>
					Deselect All
				</button>
				<label class="ml-2 flex items-center gap-1.5 text-xs text-[var(--dash-text-secondary)]">
					<input
						type="checkbox"
						bind:checked={showUnchanged}
						class="rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
					/>
					Show unchanged
				</label>
			</div>
			<span class="text-sm text-[var(--dash-text-secondary)]">
				{enabledCount} change{enabledCount !== 1 ? 's' : ''} selected
			</span>
		</div>
	</Card>

	{#if error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{error}</p>
		</div>
	{/if}

	<DiffSections bind:diff {incomingData} {isPartial} {showUnchanged} />

	<!-- No changes message -->
	{#if diff.stats.totalChanges === 0 && !isPartial}
		<Card padding="responsive">
			<div class="py-8 text-center">
				<FontAwesomeIcon icon={faCheck} class="mx-auto mb-3 h-12 w-12 text-[var(--dash-success)]" />
				<h3 class="mb-1 font-semibold text-[var(--dash-text)]">No differences found</h3>
				<p class="text-sm text-[var(--dash-text-secondary)]">
					The imported data matches your current profile.
				</p>
			</div>
		</Card>
	{:else if diff.stats.totalChanges === 0 && isPartial}
		<Card padding="responsive">
			<div class="py-4 text-center">
				<FontAwesomeIcon icon={faCheck} class="mx-auto mb-2 h-10 w-10 text-[var(--dash-success)]" />
				<h3 class="mb-1 font-semibold text-[var(--dash-text)]">All data already matches</h3>
				<p class="text-sm text-[var(--dash-text-secondary)]">
					The parsed data from this document is already in your profile.
				</p>
			</div>
		</Card>
	{/if}

	<ParserDebug {incomingData} {debugSections} {isPartial} />

	<!-- Submit -->
	<form
		method="POST"
		action="?/applyDiff"
		use:enhance={({ formData }) => {
			formData.set('payload', JSON.stringify(buildPayload(diff)));
			onLoadingChange(true);
			return async ({ result, update }) => {
				onLoadingChange(false);
				if (result.type === 'redirect') {
					// eslint-disable-next-line svelte/no-navigation-without-resolve
					await goto(result.location, { refreshAll: true });
				} else {
					await update();
				}
			};
		}}
		class="sticky bottom-0 z-10 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-4 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] sm:p-6"
	>
		<input type="hidden" name="payload" value="" />
		<!-- pr-12 keeps the buttons clear of the round assistant and menu buttons in the corner. -->
		<div class="flex items-center justify-between pr-12">
			<button
				type="button"
				onclick={onBack}
				class="flex items-center gap-2 rounded-lg border border-[var(--dash-border)] px-4 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
			>
				<FontAwesomeIcon icon={faArrowLeft} class="h-4 w-4" />
				Back
			</button>

			<div class="flex items-center gap-3">
				<span class="hidden text-sm text-[var(--dash-text-secondary)] sm:inline">
					{enabledCount} change{enabledCount !== 1 ? 's' : ''} selected
				</span>
				<button
					type="submit"
					disabled={enabledCount === 0 || isLoading}
					class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
				>
					{#if isLoading}
						<Spinner size="w-4 h-4" />
						Applying...
					{:else}
						<FontAwesomeIcon icon={faCheck} class="h-4 w-4" />
						Apply Changes
					{/if}
				</button>
			</div>
		</div>
	</form>
</div>
