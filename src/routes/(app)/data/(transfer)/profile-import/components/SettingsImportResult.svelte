<script lang="ts">
	/** What a settings import did, and what it left out. */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheckCircle } from '@fortawesome/free-solid-svg-icons';
	import type { SettingsImportSummary } from '#lib/server/export/settings-import.ts';

	let { summary }: { summary: SettingsImportSummary } = $props();

	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

	const done = $derived(
		[
			summary.tasksDeleted > 0 && `${plural(summary.tasksDeleted, 'old import task')} deleted`,
			summary.tasksInserted > 0 && `${plural(summary.tasksInserted, 'import task')} added`,
			summary.matchConfigUpdated && 'Job preferences updated',
			summary.emailDigestUpdated && 'Matches by email updated',
			summary.salaryUpdated && 'Salary expectations updated',
			summary.directivesImported > 0 &&
				`${plural(summary.directivesImported, 'AI instruction')} imported`
		].filter((line) => line !== false)
	);
	const skipped = $derived(
		[
			summary.directivesSkipped.length > 0 &&
				`Skipped AI instructions on topics this app doesn't have: ${summary.directivesSkipped.join(', ')}`,
			summary.tasksSkippedUnknownPlatform.length > 0 &&
				`Skipped ${plural(summary.tasksSkippedUnknownPlatform.length, 'import task')} for sites that aren't available here: ${summary.tasksSkippedUnknownPlatform.join(', ')}`,
			summary.tasksSkippedUrl.length > 0 &&
				`Skipped ${plural(summary.tasksSkippedUrl.length, 'import task')} with a search URL that can't be used: ${summary.tasksSkippedUrl.join(', ')}`
		].filter((line) => line !== false)
	);
</script>

<div
	role="status"
	class="flex items-start gap-3 rounded-lg border border-[var(--dash-success)] bg-[var(--dash-success-light)] p-4 text-sm"
>
	<FontAwesomeIcon icon={faCheckCircle} class="mt-0.5 h-4 w-4 text-[var(--dash-success)]" />
	<div class="min-w-0 space-y-1 text-[var(--dash-text)]">
		<p class="font-medium">Settings imported</p>
		<ul class="list-inside list-disc">
			{#each done as line (line)}<li>{line}</li>{/each}
			{#each skipped as line (line)}
				<li class="break-words text-[var(--dash-warning)]">{line}</li>
			{/each}
		</ul>
	</div>
</div>
