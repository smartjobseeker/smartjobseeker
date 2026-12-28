<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faDatabase,
		faDownload,
		faFileLines,
		faBriefcase,
		faUser,
		faLayerGroup,
		faSlidersH
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import EmptyState from '../../../profile/components/EmptyState.svelte';
	import SettingsExportCard from './components/SettingsExportCard.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let exports = $derived(data.exports);
	let contents = $derived(data.contents);
	let exporting = $state(false);

	// Export options
	let scope = $state<'profile' | 'full'>('profile');
	let includeDocuments = $state(true);
	// The search settings (ExportEnvelope.settings); a restore as a new
	// profile applies them.
	let includeSettings = $state(true);
	// Which jobs travel beside the ones applied to (export-jobs.ts).
	let jobs = $state<'applied' | 'kept' | 'all'>('kept');

	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
	const jobChoices = $derived([
		{
			value: 'applied' as const,
			label: 'Only the jobs you applied to',
			hint: 'Each application takes its job along'
		},
		{
			value: 'kept' as const,
			label: `Also the jobs you added or saved (${contents.keptJobCount})`,
			hint: 'Jobs you entered yourself, and the ones you saved from your list'
		},
		{
			value: 'all' as const,
			label: `Every job in your list (${contents.allJobCount})`,
			hint: 'Also what your searches found'
		}
	]);

	/** Every job the archive carries is matched again where it is imported, and
	 *  matching costs credits there, so the choice above says what it will cost. */
	const matchingNote = $derived.by(() => {
		const extra =
			jobs === 'all' ? contents.allJobCount : jobs === 'kept' ? contents.keptJobCount : 0;
		const total = contents.appliedJobCount + extra;
		if (total === 0) return null;
		const each = total === 1 ? 'it is' : `each of these ${total} jobs is`;
		const note = `Where you import this file, ${each} matched against the profile there`;
		if (contents.matchCredits == null) {
			return `${note}, which takes a while for many.`;
		}
		const cost = total * contents.matchCredits;
		return (
			`${note}. Matching uses about ${contents.matchCredits} credits a job, ` +
			`so up to about ${cost.toLocaleString('en-US')} credits for this choice.`
		);
	});

	function formatDate(date: Date | string | null): string {
		if (!date) return '';
		const d = typeof date === 'string' ? new Date(date) : date;
		return d.toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}

	function getFileTypeLabel(type: string): string {
		switch (type) {
			case 'pdf':
				return 'PDF';
			case 'html':
				return 'HTML';
			case 'docx':
				return 'Word';
			case 'json':
				return 'JSON';
			case 'zip':
				return 'ZIP';
			case 'txt':
				return 'Text';
			default:
				return type.toUpperCase();
		}
	}

	function formatFileSize(bytes: bigint | number | null | undefined): string {
		if (!bytes) return '';
		const size = Number(bytes);
		if (size < 1024) return `${size} B`;
		if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
		return `${(size / (1024 * 1024)).toFixed(1)} MB`;
	}

	function handleExport() {
		exporting = true;
		return async ({ update }: { update: (options?: { reset?: boolean }) => Promise<void> }) => {
			// A reset unticks what goes into the archive, and the next export
			// would leave it out.
			await update({ reset: false });
			exporting = false;
		};
	}

	const exportDescription = $derived(
		scope === 'full'
			? 'Export everything this profile holds: the profile, your applications with their jobs, timelines and files, interview preparation, posts, salary settings and your conversations with the assistant'
			: 'Export your profile data (resume/CV)'
	);

	const exportButtonText = $derived(
		exporting ? 'Exporting...' : `Export ${scope === 'full' ? 'Full Account' : 'Profile'} (ZIP)`
	);

	/** Spell out what lands in the archive — a category at zero should be
	 *  visible, not silently absent. */
	const contentsSummary = $derived.by(() => {
		const parts = [
			`${contents.mediaCount} image${contents.mediaCount === 1 ? '' : 's'} (photos, logos)`
		];
		if (includeDocuments) {
			parts.push(
				`${contents.documentCount} uploaded document${contents.documentCount === 1 ? '' : 's'}` +
					(contents.documentBytes ? ` (${formatFileSize(contents.documentBytes)})` : '')
			);
		}
		if (includeSettings) {
			parts.push(`your search settings (${plural(contents.taskCount, 'search task')})`);
		}
		if (scope === 'full' && jobs !== 'applied') {
			const extra = jobs === 'all' ? contents.allJobCount : contents.keptJobCount;
			parts.push(`${plural(extra, 'job')} you did not apply to`);
		}
		return `Includes ${parts.join(', ')}.`;
	});
</script>

<svelte:head>
	<title>Export - Data & Settings - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	{#if form?.success}
		<div class="rounded-lg border border-[var(--dash-success)] bg-[var(--dash-success-light)] p-4">
			<p class="text-sm text-[var(--dash-success)]">
				Data exported successfully. You can download it from the list below.
			</p>
		</div>
	{/if}

	<!-- Export Options -->
	<Card padding="lg">
		<div class="flex items-start gap-4">
			<div
				class="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-lg bg-[var(--dash-bg)]"
			>
				<FontAwesomeIcon icon={faDatabase} class="h-6 w-6 text-indigo-600" />
			</div>
			<div class="flex-1">
				<h3 class="mb-1 font-medium text-[var(--dash-text)]">Export Options</h3>
				<p class="mb-4 text-sm text-[var(--dash-text-secondary)]">
					{exportDescription}
				</p>

				<form method="POST" action="?/export" use:enhance={handleExport}>
					<input type="hidden" name="scope" value={scope} />
					<input type="hidden" name="includeDocuments" value={includeDocuments.toString()} />
					<input type="hidden" name="includeSettings" value={includeSettings.toString()} />
					<input type="hidden" name="jobs" value={jobs} />

					<!-- Scope Selection -->
					<div class="mb-4">
						<p
							id="export-scope-label"
							class="mb-2 block text-sm font-medium text-[var(--dash-text)]"
						>
							What to export
						</p>
						<div
							role="group"
							aria-labelledby="export-scope-label"
							class="flex flex-col gap-3 sm:flex-row"
						>
							<button
								type="button"
								onclick={() => (scope = 'profile')}
								class="flex flex-1 items-center gap-3 rounded-lg border p-3 transition-colors {scope ===
								'profile'
									? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/5'
									: 'border-[var(--dash-border)] hover:border-[var(--dash-primary)]/50'}"
							>
								<FontAwesomeIcon
									icon={faUser}
									class="h-5 w-5 {scope === 'profile'
										? 'text-[var(--dash-primary)]'
										: 'text-[var(--dash-text-muted)]'}"
								/>
								<div class="text-left">
									<div
										class="font-medium {scope === 'profile'
											? 'text-[var(--dash-primary)]'
											: 'text-[var(--dash-text)]'}"
									>
										Profile Only
									</div>
									<div class="text-xs text-[var(--dash-text-secondary)]">
										Resume, skills, experience
									</div>
								</div>
							</button>
							<button
								type="button"
								onclick={() => (scope = 'full')}
								class="flex flex-1 items-center gap-3 rounded-lg border p-3 transition-colors {scope ===
								'full'
									? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/5'
									: 'border-[var(--dash-border)] hover:border-[var(--dash-primary)]/50'}"
							>
								<FontAwesomeIcon
									icon={faLayerGroup}
									class="h-5 w-5 {scope === 'full'
										? 'text-[var(--dash-primary)]'
										: 'text-[var(--dash-text-muted)]'}"
								/>
								<div class="text-left">
									<div
										class="font-medium {scope === 'full'
											? 'text-[var(--dash-primary)]'
											: 'text-[var(--dash-text)]'}"
									>
										Full Account
									</div>
									<div class="text-xs text-[var(--dash-text-secondary)]">
										Profile + applications, interview prep, posts, assistant chats
									</div>
								</div>
							</button>
						</div>
					</div>

					<!-- Jobs, for the full account. The ones applied to always travel with
					     their applications; the rest are the person's choice. -->
					{#if scope === 'full'}
						<fieldset class="mb-4">
							<legend class="mb-2 block text-sm font-medium text-[var(--dash-text)]">
								<FontAwesomeIcon
									icon={faBriefcase}
									class="mr-1 h-4 w-4 text-[var(--dash-text-muted)]"
								/>
								Which jobs to take along
							</legend>
							<div class="flex flex-col gap-2">
								{#each jobChoices as choice (choice.value)}
									<label
										class="flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors {jobs ===
										choice.value
											? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/5'
											: 'border-[var(--dash-border)] hover:border-[var(--dash-primary)]/50'}"
									>
										<input
											type="radio"
											name="jobs-choice"
											value={choice.value}
											bind:group={jobs}
											class="mt-0.5 h-4 w-4 border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
										/>
										<div>
											<div
												class="font-medium {jobs === choice.value
													? 'text-[var(--dash-primary)]'
													: 'text-[var(--dash-text)]'}"
											>
												{choice.label}
											</div>
											<div class="text-xs text-[var(--dash-text-secondary)]">{choice.hint}</div>
										</div>
									</label>
								{/each}
							</div>
							{#if matchingNote}
								<p class="mt-2 text-xs text-[var(--dash-text-secondary)]">{matchingNote}</p>
							{/if}
						</fieldset>
					{/if}

					<!-- Documents option. Everything else always ships; documents are the
					     one category big enough to be worth declining. -->
					{#if contents.documentCount > 0}
						<div class="mb-4">
							<label
								class="flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors {includeDocuments
									? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/5'
									: 'border-[var(--dash-border)] hover:border-[var(--dash-primary)]/50'}"
							>
								<input
									type="checkbox"
									bind:checked={includeDocuments}
									class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
								/>
								<FontAwesomeIcon
									icon={faFileLines}
									class="h-5 w-5 {includeDocuments
										? 'text-[var(--dash-primary)]'
										: 'text-[var(--dash-text-muted)]'}"
								/>
								<div>
									<div
										class="font-medium {includeDocuments
											? 'text-[var(--dash-primary)]'
											: 'text-[var(--dash-text)]'}"
									>
										Uploaded documents ({formatFileSize(contents.documentBytes)})
									</div>
									<div class="text-xs text-[var(--dash-text-secondary)]">
										Extracted text of files you uploaded to work and personal projects
									</div>
								</div>
							</label>
						</div>
					{/if}

					<div class="mb-4">
						<label
							class="flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors {includeSettings
								? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/5'
								: 'border-[var(--dash-border)] hover:border-[var(--dash-primary)]/50'}"
						>
							<input
								type="checkbox"
								bind:checked={includeSettings}
								class="h-4 w-4 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
							/>
							<FontAwesomeIcon
								icon={faSlidersH}
								class="h-5 w-5 {includeSettings
									? 'text-[var(--dash-primary)]'
									: 'text-[var(--dash-text-muted)]'}"
							/>
							<div>
								<div
									class="font-medium {includeSettings
										? 'text-[var(--dash-primary)]'
										: 'text-[var(--dash-text)]'}"
								>
									Search settings
								</div>
								<div class="text-xs text-[var(--dash-text-secondary)]">
									{plural(contents.taskCount, 'search task')}, match preferences{contents.hasMatchConfig
										? ''
										: ' (none set)'}, email digest and your writing directives. Restored as a new
									profile, it gets them; a profile it replaces keeps its own.
								</div>
							</div>
						</label>
					</div>

					<p class="mb-4 text-xs text-[var(--dash-text-secondary)]">
						{contentsSummary}
					</p>

					<div class="flex flex-wrap items-center gap-3">
						<button
							type="submit"
							name="format"
							value="zip"
							disabled={exporting}
							class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
						>
							{#if exporting}
								<span
									class="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
								></span>
								Exporting...
							{:else}
								<FontAwesomeIcon icon={faDownload} class="h-4 w-4" />
								{exportButtonText}
							{/if}
						</button>

						<button
							type="submit"
							name="format"
							value="json"
							disabled={exporting}
							class="text-sm text-[var(--dash-text-secondary)] underline underline-offset-2 transition-colors hover:text-[var(--dash-primary)] disabled:cursor-not-allowed disabled:opacity-50"
						>
							Export data only (JSON)
						</button>
					</div>
				</form>
			</div>
		</div>
	</Card>

	<SettingsExportCard taskCount={contents.taskCount} hasMatchConfig={contents.hasMatchConfig} />

	<!-- Existing Exports -->
	{#if exports.length > 0}
		<div>
			<h2 class="text-lg font-semibold text-[var(--dash-text)]">Previous Exports</h2>
			<p class="mb-4 text-sm text-[var(--dash-text-secondary)]">
				The newest {data.keptExports} are kept. Download one to keep it longer.
			</p>
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
				{#each exports as exp (exp.id)}
					<a
						href="{resolve('/(app)/data/(transfer)/profile-export/download')}?id={exp.id}"
						download
						class="block rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-4 transition-colors hover:border-[var(--dash-primary)]"
					>
						<div class="flex items-center gap-3">
							<div
								class="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--dash-bg)]"
							>
								<FontAwesomeIcon icon={faDownload} class="h-5 w-5 text-gray-600" />
							</div>
							<div class="min-w-0 flex-1">
								<div class="flex items-center gap-2">
									<span
										class="rounded bg-[var(--dash-bg)] px-2 py-0.5 text-xs font-medium text-gray-700"
									>
										{getFileTypeLabel(exp.file_type)}
									</span>
									<span class="text-xs text-[var(--dash-text-secondary)]">
										{exp.export_format || exp.export_type}
									</span>
								</div>
								<p class="mt-1 truncate text-sm text-[var(--dash-text)]">
									{exp.description || 'Export file'}
								</p>
								<div class="flex items-center gap-2 text-xs text-[var(--dash-text-secondary)]">
									<span>{formatDate(exp.date_created)}</span>
									{#if exp.file?.filesize}
										<span>•</span>
										<span>{formatFileSize(exp.file.filesize)}</span>
									{/if}
								</div>
							</div>
						</div>
					</a>
				{/each}
			</div>
		</div>
	{:else}
		<EmptyState
			icon={faDatabase}
			title="No data exports yet"
			description="Export your profile data to create a backup or transfer your information. Choose your options above and click export."
		/>
	{/if}
</div>
