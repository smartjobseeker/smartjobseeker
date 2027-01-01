<script lang="ts">
	/*
	 * Search settings on their own: a file from the settings-only export, for
	 * copying a search setup between profiles. Applied to the selected profile
	 * by `?/importSettings`. Only what the file holds is asked about.
	 */
	import { enhance } from '$app/forms';
	import Spinner from '#lib/components/Spinner.svelte';
	import type { SettingsExportData } from '#lib/server/export/settings-types.ts';

	interface Props {
		file: File;
		contents: SettingsExportData;
		profileName: string;
		onDone: () => void;
		onError: (error: string | null) => void;
	}

	let { file, contents, profileName, onDone, onError }: Props = $props();

	let importing = $state(false);

	const taskCount = $derived(contents.search_tasks?.length ?? 0);
	const directiveCount = $derived(contents.directives?.length ?? 0);

	const parts = $derived(
		[
			{ name: 'applyMatchConfig', label: 'Job preferences', present: !!contents.match_config },
			{ name: 'applyEmailDigest', label: 'Matches by email', present: !!contents.email_digest },
			{ name: 'applySalary', label: 'Salary expectations', present: !!contents.salary },
			{
				name: 'applyDirectives',
				label: `${directiveCount} AI instruction${directiveCount === 1 ? '' : 's'}`,
				present: directiveCount > 0
			}
		].filter((p) => p.present)
	);

	const checkboxClass =
		'h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]';
</script>

<form
	method="POST"
	action="?/importSettings"
	enctype="multipart/form-data"
	use:enhance={({ formData }) => {
		formData.set('file', file);
		importing = true;
		onError(null);
		return async ({ result, update }) => {
			if (result.type === 'error') onError("The import didn't work. Try again in a minute.");
			// A reset would untick what to apply, also when the import was refused.
			else await update({ reset: false });
			importing = false;
			// The file goes, so it is not imported twice.
			if (result.type === 'success') onDone();
		};
	}}
	class="space-y-4"
>
	<div>
		<h3 class="text-sm font-semibold text-[var(--dash-text)] sm:text-base">Search settings</h3>
		<p class="text-xs text-[var(--dash-text-secondary)] sm:text-sm">
			For {profileName}{parts.length > 0 ? '. What you tick replaces what it has now' : ''}
		</p>
	</div>

	{#if parts.length > 0}
		<div class="space-y-2">
			{#each parts as part (part.name)}
				<label class="flex cursor-pointer items-center gap-2 text-sm text-[var(--dash-text)]">
					<input type="checkbox" name={part.name} checked class={checkboxClass} />
					{part.label}
				</label>
			{/each}
		</div>
	{/if}

	{#if taskCount > 0}
		<div class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] p-3">
			<p class="text-sm text-[var(--dash-text)]">
				{taskCount} import task{taskCount === 1 ? '' : 's'} will be added
			</p>
			<label class="mt-2 flex cursor-pointer items-start gap-2 text-sm text-[var(--dash-text)]">
				<input type="checkbox" name="replaceExistingTasks" class="mt-0.5 {checkboxClass}" />
				<span>
					Delete my current import tasks first
					<span class="block text-xs text-[var(--dash-text-secondary)]">
						With their run history. This can't be undone
					</span>
				</span>
			</label>
		</div>
	{/if}

	<div class="flex justify-end">
		<button
			type="submit"
			disabled={importing}
			class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
		>
			{#if importing}
				<Spinner size="w-4 h-4" />
				Importing...
			{:else}
				Import
			{/if}
		</button>
	</div>
</form>
