<script lang="ts">
	import type { SettingsImportSummary } from '#lib/server/export/settings-import.ts';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faExclamationTriangle,
		faFileUpload,
		faSlidersH,
		faUpload,
		faCheckCircle
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../../components/Card.svelte';

	/*
	 * Settings on their own: a file from the settings-only export, applied to
	 * the selected profile. What an archive carries is applied by the restore
	 * above, so this is for copying a search setup between profiles. Its
	 * action is `?/importSettings` on this page; its result has keys of its
	 * own so an archive's error does not show here too.
	 */
	let {
		form
	}: { form: { settingsError?: string; summary?: SettingsImportSummary } | null | undefined } =
		$props();

	let file = $state<File | null>(null);
	let fileName = $state('');
	let replaceExistingTasks = $state(false);
	let applyMatchConfig = $state(true);
	let applyEmailDigest = $state(true);
	let applySalary = $state(true);
	let applyDirectives = $state(true);
	let importing = $state(false);
	let fileInput = $state<HTMLInputElement>();

	function handleFileChange(event: Event) {
		const input = event.target as HTMLInputElement;
		file = input.files?.[0] ?? null;
		fileName = file?.name ?? '';
	}

	function handleImport() {
		importing = true;
		return async ({
			result,
			update
		}: {
			result: { type: string };
			update: (options?: { reset?: boolean }) => Promise<void>;
		}) => {
			// A reset would untick what to apply, and the next file would be
			// imported without it.
			await update({ reset: false });
			if (result.type === 'success') {
				// Except the one that deletes: it is chosen for one file at a
				// time. The file goes too, so it is not imported twice.
				replaceExistingTasks = false;
				file = null;
				fileName = '';
				if (fileInput) fileInput.value = '';
			}
			importing = false;
		};
	}
</script>

<div class="space-y-6">
	{#if form?.settingsError}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.settingsError}</p>
		</div>
	{/if}

	{#if form?.summary}
		<Card padding="lg">
			<div class="flex items-start gap-3">
				<FontAwesomeIcon icon={faCheckCircle} class="mt-0.5 h-5 w-5 text-[var(--dash-success)]" />
				<div class="space-y-1 text-sm">
					<p class="font-medium text-[var(--dash-text)]">Settings imported successfully</p>
					<ul class="list-inside list-disc text-[var(--dash-text-secondary)]">
						{#if form.summary.tasksDeleted > 0}
							<li>
								{form.summary.tasksDeleted} existing task{form.summary.tasksDeleted === 1
									? ''
									: 's'} replaced
							</li>
						{/if}
						<li>
							{form.summary.tasksInserted} import task{form.summary.tasksInserted === 1 ? '' : 's'} added
						</li>
						{#if form.summary.platformProfilesCreated > 0}
							<li>
								Auto-linked existing credential{form.summary.platformProfilesCreated === 1
									? ''
									: 's'} for {form.summary.platformProfilesCreated} platform{form.summary
									.platformProfilesCreated === 1
									? ''
									: 's'}
							</li>
						{/if}
						{#if form.summary.matchConfigUpdated}
							<li>Match config updated</li>
						{/if}
						{#if form.summary.emailDigestUpdated}
							<li>Email digest preferences updated</li>
						{/if}
						{#if form.summary.salaryUpdated}
							<li>Salary settings updated</li>
						{/if}
						{#if form.summary.directivesImported > 0}
							<li>
								{form.summary.directivesImported} directive{form.summary.directivesImported === 1
									? ''
									: 's'} imported
							</li>
						{/if}
						{#if form.summary.directivesSkipped.length > 0}
							<li class="text-[var(--dash-warning)]">
								Skipped directives on topics this app does not have: {form.summary.directivesSkipped.join(
									', '
								)}
							</li>
						{/if}
						{#if form.summary.tasksSkippedUnknownPlatform.length > 0}
							<li class="text-[var(--dash-warning)]">
								Skipped {form.summary.tasksSkippedUnknownPlatform.length} task(s) for sites that are not
								available here:
								{form.summary.tasksSkippedUnknownPlatform.join(', ')}
							</li>
						{/if}
						{#if form.summary.tasksSkippedUrl.length > 0}
							<li class="break-all text-[var(--dash-warning)]">
								Skipped {form.summary.tasksSkippedUrl.length} task(s) with a search URL that can't be
								used:
								{form.summary.tasksSkippedUrl.join(', ')}
							</li>
						{/if}
						{#if form.summary.tasksWithoutCredential.length > 0}
							<li class="text-[var(--dash-warning)]">
								No credential configured on this profile for: {form.summary.tasksWithoutCredential.join(
									', '
								)} — those tasks were imported without a linked credential.
							</li>
						{/if}
					</ul>
				</div>
			</div>
		</Card>
	{/if}

	<Card padding="lg">
		<div class="flex items-start gap-4">
			<div
				class="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-lg bg-[var(--dash-bg)]"
			>
				<FontAwesomeIcon icon={faSlidersH} class="h-6 w-6 text-indigo-600" />
			</div>
			<div class="flex-1">
				<h3 class="mb-1 font-medium text-[var(--dash-text)]">Import search settings only</h3>
				<p class="mb-4 text-sm text-[var(--dash-text-secondary)]">
					Upload a settings.json file exported from another Smart Job Seeker instance. Imported
					tasks will auto-link to this profile's existing platform credentials when available.
				</p>

				<form
					method="POST"
					action="?/importSettings"
					enctype="multipart/form-data"
					use:enhance={handleImport}
				>
					<label
						class="mb-4 flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-[var(--dash-border)] p-3 transition-colors hover:border-[var(--dash-primary)]/50"
					>
						<FontAwesomeIcon icon={faFileUpload} class="h-5 w-5 text-[var(--dash-text-muted)]" />
						<input
							type="file"
							name="file"
							accept="application/json,.json"
							required
							bind:this={fileInput}
							onchange={handleFileChange}
							class="sr-only"
						/>
						<div class="text-sm">
							{#if fileName}
								<div class="font-medium text-[var(--dash-text)]">{fileName}</div>
								<div class="text-xs text-[var(--dash-text-secondary)]">
									Click to choose a different file
								</div>
							{:else}
								<div class="font-medium text-[var(--dash-text)]">Choose settings.json</div>
								<div class="text-xs text-[var(--dash-text-secondary)]">
									From "Export search settings only" on the Export tab
								</div>
							{/if}
						</div>
					</label>

					<div class="mb-4 space-y-2">
						<label class="flex cursor-pointer items-center gap-2">
							<input
								type="checkbox"
								name="replaceExistingTasks"
								bind:checked={replaceExistingTasks}
								class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)]"
							/>
							<span class="text-sm text-[var(--dash-text)]">
								Replace existing import tasks (otherwise: add alongside)
							</span>
						</label>
						<label class="flex cursor-pointer items-center gap-2">
							<input
								type="checkbox"
								name="applyMatchConfig"
								bind:checked={applyMatchConfig}
								class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)]"
							/>
							<span class="text-sm text-[var(--dash-text)]"> Apply match config from file </span>
						</label>
						<label class="flex cursor-pointer items-center gap-2">
							<input
								type="checkbox"
								name="applyEmailDigest"
								bind:checked={applyEmailDigest}
								class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)]"
							/>
							<span class="text-sm text-[var(--dash-text)]">
								Apply email digest preferences from file
							</span>
						</label>
						<label class="flex cursor-pointer items-center gap-2">
							<input
								type="checkbox"
								name="applySalary"
								bind:checked={applySalary}
								class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)]"
							/>
							<span class="text-sm text-[var(--dash-text)]">
								Apply salary settings from file (replaces existing expectations)
							</span>
						</label>
						<label class="flex cursor-pointer items-center gap-2">
							<input
								type="checkbox"
								name="applyDirectives"
								bind:checked={applyDirectives}
								class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)]"
							/>
							<span class="text-sm text-[var(--dash-text)]">
								Apply directives from file (each replaces the one on the same topic)
							</span>
						</label>
					</div>

					{#if replaceExistingTasks}
						<div
							class="mb-4 flex items-start gap-2 rounded-lg border border-[var(--dash-warning)] bg-[var(--dash-warning-light)] p-3"
						>
							<FontAwesomeIcon
								icon={faExclamationTriangle}
								class="mt-0.5 h-4 w-4 text-[var(--dash-warning)]"
							/>
							<p class="text-sm text-[var(--dash-warning)]">
								This profile's existing import tasks will be permanently deleted, along with their
								run history.
							</p>
						</div>
					{/if}

					<button
						type="submit"
						disabled={importing || !file}
						class="inline-flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if importing}
							<span
								class="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
							></span>
							Importing...
						{:else}
							<FontAwesomeIcon icon={faUpload} class="h-4 w-4" />
							Import settings
						{/if}
					</button>
				</form>
			</div>
		</div>
	</Card>
</div>
