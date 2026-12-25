<script lang="ts">
	/*
	 * Copying one entry into a project, from its menu.
	 */
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import type { RecordEntry } from './activity-stream';
	import type { EntryActions, ProjectTarget } from './entry-actions.svelte.ts';

	let {
		entry,
		actions,
		projectTargets
	}: { entry: RecordEntry; actions: EntryActions; projectTargets: ProjectTarget[] } = $props();

	const { promoteTarget, promoting, promoteResult, promoteEntry } = $derived(actions);

	const sideTargets = $derived(projectTargets.filter((t) => t.kind === 'side_project'));
	const roleTargets = $derived(projectTargets.filter((t) => t.kind === 'work_experience_project'));

	function sourcesHref(target: ProjectTarget): ResolvedPathname {
		return target.kind === 'side_project'
			? resolve('/(app)/profile/(data)/side-projects/[id]/sources', { id: String(target.id) })
			: resolve('/(app)/profile/(data)/work-experience/[id]/projects/[pid]/sources', {
					id: String(target.workExperienceId),
					pid: String(target.id)
				});
	}
</script>

<!--
  The success line links to where the copy landed: it is
  invisible from this page, and a change you cannot see land is
  one you go and check.
-->
<div class="mt-2 rounded-md border border-[var(--dash-border)] p-2.5">
	<p class="text-xs text-[var(--dash-text-secondary)]">
		Copy this entry's text into a project's Materials, so it counts as evidence for that project in
		every letter, answer and cheat sheet — not only on this application.
	</p>
	{#if projectTargets.length === 0}
		<p class="mt-2 text-xs text-[var(--dash-text-muted)] italic">
			You have no projects yet. Add one under Work experience or Side projects first.
		</p>
	{:else}
		<div class="mt-2 flex flex-wrap items-center gap-2">
			<select
				bind:value={actions.promoteTarget}
				class="min-w-0 flex-1 rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1.5 text-xs text-[var(--dash-text)]"
			>
				<option value="">Choose a project…</option>
				{#if sideTargets.length > 0}
					<optgroup label="Side projects">
						{#each sideTargets as target (target.id)}
							<option value={`${target.kind}:${target.id}`}>{target.name}</option>
						{/each}
					</optgroup>
				{/if}
				{#if roleTargets.length > 0}
					<optgroup label="Work experience">
						{#each roleTargets as target (target.id)}
							<option value={`${target.kind}:${target.id}`}>
								{target.context} · {target.name}
							</option>
						{/each}
					</optgroup>
				{/if}
			</select>
			<button
				type="button"
				onclick={() => promoteEntry(entry.id)}
				disabled={!promoteTarget || promoting}
				class="rounded-md bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
			>
				{promoting ? 'Copying…' : 'Copy to project'}
			</button>
			<button
				type="button"
				onclick={() => (actions.promotingId = null)}
				class="rounded-md border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
			>
				{promoteResult?.ok ? 'Done' : 'Cancel'}
			</button>
		</div>
	{/if}
	{#if promoteResult}
		<p
			class="mt-2 text-xs {promoteResult.ok
				? 'text-[var(--dash-text-secondary)]'
				: 'text-[var(--dash-error)]'}"
		>
			{promoteResult.message}
			{#if promoteResult.ok}
				<a
					href={sourcesHref(promoteResult.target)}
					class="text-[var(--dash-primary)] hover:underline"
				>
					Open its Materials
				</a>
			{/if}
		</p>
	{/if}
</div>
