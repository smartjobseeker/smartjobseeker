<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faChevronDown, faDownload } from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import Card from '../../../components/Card.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const contents = $derived(data.contents);
	let exporting = $state(false);

	type Target = 'full' | 'profile' | 'settings';
	let target = $state<Target>('full');
	const targets: { value: Target; label: string; hint: string }[] = [
		{
			value: 'full',
			label: 'Everything',
			hint: 'Your profile, applications, interview prep, posts and assistant chats'
		},
		{
			value: 'profile',
			label: 'Only my profile',
			hint: 'Your CV content, with pictures and documents'
		},
		{
			value: 'settings',
			label: 'Only my search settings',
			hint: 'To give another profile the same search setup'
		}
	];

	// What an archive leaves out, for whoever opens the options.
	let includeDocuments = $state(true);
	let includeSettings = $state(true);
	let dataOnly = $state(false);
	// Which jobs travel beside the ones applied to (export-jobs.ts).
	let jobs = $state<'applied' | 'kept' | 'all'>('kept');
	const jobChoices = $derived([
		{ value: 'applied' as const, label: 'Only the ones you applied to' },
		{
			value: 'kept' as const,
			label: `Also the ones you added or saved (${contents.keptJobCount})`
		},
		{ value: 'all' as const, label: `Every job in your list (${contents.allJobCount})` }
	]);

	// A settings file is made as it downloads, from these.
	let settingsParts = $state([
		{ key: 'tasks', label: 'Import tasks', on: true },
		{ key: 'match', label: 'Job preferences', on: true },
		{ key: 'digest', label: 'Matches by email', on: true },
		{ key: 'salary', label: 'Salary expectations', on: true },
		{ key: 'directives', label: 'AI instructions', on: true }
	]);
	const settingsQuery = $derived(
		settingsParts.map((part) => `${part.key}=${part.on ? 1 : 0}`).join('&')
	);
	const noSettings = $derived(settingsParts.every((part) => !part.on));

	const downloadPath = resolve('/(app)/data/(transfer)/profile-export/download');

	function download(exportId: number) {
		const link = document.createElement('a');
		link.href = `${downloadPath}?id=${exportId}`;
		link.download = '';
		link.click();
	}

	function handleExport() {
		exporting = true;
		return async ({
			result,
			update
		}: {
			result: { type: string; data?: Record<string, unknown> };
			update: (options?: { reset?: boolean }) => Promise<void>;
		}) => {
			// A reset unticks what goes into the archive, and the next export
			// would leave it out.
			await update({ reset: false });
			exporting = false;
			if (result.type === 'success' && typeof result.data?.exportId === 'number') {
				download(result.data.exportId);
			}
		};
	}

	function formatDate(date: Date | string | null): string {
		if (!date) return '';
		return new Date(date).toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}

	function formatFileSize(bytes: bigint | number | null | undefined): string {
		if (!bytes) return '';
		const size = Number(bytes);
		if (size < 1024) return `${size} B`;
		if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
		return `${(size / (1024 * 1024)).toFixed(1)} MB`;
	}

	const inputClass =
		'h-4 w-4 flex-shrink-0 border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]';
	const optionClass = 'flex cursor-pointer items-center gap-2 text-sm text-[var(--dash-text)]';
	const buttonClass =
		'inline-flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50';
</script>

<svelte:head>
	<title>Export - Data & Settings - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<Card padding="responsive">
		<form method="POST" action="?/export" use:enhance={handleExport} class="space-y-4">
			<input type="hidden" name="scope" value={target} />
			<input type="hidden" name="format" value={dataOnly ? 'json' : 'zip'} />
			<input type="hidden" name="includeDocuments" value={includeDocuments.toString()} />
			<input type="hidden" name="includeSettings" value={includeSettings.toString()} />
			<input type="hidden" name="jobs" value={jobs} />

			{#if form?.error}
				<div
					role="alert"
					class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4"
				>
					<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
				</div>
			{/if}

			<div role="radiogroup" aria-label="What to export" class="grid gap-2 sm:grid-cols-3">
				{#each targets as choice (choice.value)}
					<label
						class="flex cursor-pointer items-start gap-2 rounded-lg border p-3 transition-colors {target ===
						choice.value
							? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/5'
							: 'border-[var(--dash-border)] hover:border-[var(--dash-primary)]/50'}"
					>
						<input
							type="radio"
							name="target"
							value={choice.value}
							bind:group={target}
							class="mt-0.5 {inputClass}"
						/>
						<span class="text-sm text-[var(--dash-text)]">
							{choice.label}
							<span class="block text-xs text-[var(--dash-text-secondary)]">{choice.hint}</span>
						</span>
					</label>
				{/each}
			</div>

			<details class="group">
				<summary
					class="inline-flex cursor-pointer list-none items-center gap-1.5 text-sm text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)] [&::-webkit-details-marker]:hidden"
				>
					<FontAwesomeIcon
						icon={faChevronDown}
						class="h-3 w-3 -rotate-90 transition-transform group-open:rotate-0"
					/>
					Options
				</summary>
				<div
					class="mt-3 space-y-3 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] p-3 sm:p-4"
				>
					{#if target === 'settings'}
						{#each settingsParts as part (part.key)}
							<label class={optionClass}>
								<input type="checkbox" bind:checked={part.on} class="rounded {inputClass}" />
								{part.label}{part.key === 'tasks' ? ` (${contents.taskCount})` : ''}
							</label>
						{/each}
					{:else}
						{#if target === 'full'}
							<fieldset class="space-y-2">
								<legend class="mb-2 text-sm font-medium text-[var(--dash-text)]">Jobs</legend>
								{#each jobChoices as choice (choice.value)}
									<label class={optionClass}>
										<input
											type="radio"
											name="jobs-choice"
											value={choice.value}
											bind:group={jobs}
											class={inputClass}
										/>
										{choice.label}
									</label>
								{/each}
							</fieldset>
						{/if}
						<label class={optionClass}>
							<input type="checkbox" bind:checked={includeSettings} class="rounded {inputClass}" />
							Search settings
						</label>
						{#if contents.documentCount > 0 && !dataOnly}
							<label class={optionClass}>
								<input
									type="checkbox"
									bind:checked={includeDocuments}
									class="rounded {inputClass}"
								/>
								Uploaded documents ({formatFileSize(contents.documentBytes)})
							</label>
						{/if}
						<label class={optionClass}>
							<input type="checkbox" bind:checked={dataOnly} class="rounded {inputClass}" />
							Text only, as a JSON file without pictures or documents
						</label>
					{/if}
					<p class="text-xs text-[var(--dash-text-secondary)]">
						Devices and the job sites you signed in to on them are never included.
					</p>
				</div>
			</details>

			<div class="flex justify-end">
				{#if target === 'settings' && !noSettings}
					<a
						href="{resolve('/(app)/data/(transfer)/settings-export/download')}?{settingsQuery}"
						download
						class={buttonClass}
					>
						<FontAwesomeIcon icon={faDownload} class="h-4 w-4" />
						Export
					</a>
				{:else}
					<button type="submit" disabled={exporting || target === 'settings'} class={buttonClass}>
						{#if exporting}
							<Spinner size="w-4 h-4" />
							Exporting...
						{:else}
							<FontAwesomeIcon icon={faDownload} class="h-4 w-4" />
							Export
						{/if}
					</button>
				{/if}
			</div>
		</form>
	</Card>

	{#if data.exports.length > 0}
		<Card padding="responsive">
			<h3 class="font-medium text-[var(--dash-text)]">Previous exports</h3>
			<p class="mb-2 text-xs text-[var(--dash-text-secondary)]">
				The newest {data.keptExports} are kept.
			</p>
			<ul class="divide-y divide-[var(--dash-border)]">
				{#each data.exports as exp (exp.id)}
					<li>
						<a
							href="{resolve('/(app)/data/(transfer)/profile-export/download')}?id={exp.id}"
							download
							class="flex items-center gap-3 py-2 text-[var(--dash-text)] transition-colors hover:text-[var(--dash-primary)]"
						>
							<span class="min-w-0 flex-1">
								<span class="block truncate text-sm">
									{exp.export_format?.startsWith('full')
										? 'Everything'
										: 'Profile'}{exp.file_type === 'json' ? ', text only' : ''}
								</span>
								<span class="block text-xs text-[var(--dash-text-secondary)]">
									{[formatDate(exp.date_created), formatFileSize(exp.file?.filesize)]
										.filter(Boolean)
										.join(' · ')}
								</span>
							</span>
							<FontAwesomeIcon icon={faDownload} class="h-4 w-4 flex-shrink-0" />
							<span class="sr-only">Download</span>
						</a>
					</li>
				{/each}
			</ul>
		</Card>
	{/if}
</div>
