<script lang="ts">
	/*
	 * One place for every file. What it is gets read from the file
	 * (import-file.ts), and only the questions that kind needs follow.
	 */
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCloudUploadAlt, faFile, faTimes } from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import SpecialCategoriesCheckbox from '#lib/components/legal/SpecialCategoriesCheckbox.svelte';
	import type { SettingsImportSummary } from '#lib/server/export/settings-import.ts';
	import type { ResumeData } from '#lib/server/resume/types.ts';
	import Card from '../../../../components/Card.svelte';
	import ExportFileForm from './ExportFileForm.svelte';
	import SettingsFileForm from './SettingsFileForm.svelte';
	import SettingsImportResult from './SettingsImportResult.svelte';
	import { readImportFile, type ImportFile } from './import-file';

	interface Props {
		isLoading: boolean;
		error: string | null;
		/** Null for an account with no profile yet. */
		profileName: string | null;
		settingsSummary: SettingsImportSummary | null;
		onParsed: (data: ResumeData) => void;
		onError: (error: string | null) => void;
		/** Another file, so what the page says about the last one goes. */
		onNewFile: () => void;
		onLoadingChange: (loading: boolean) => void;
	}

	let {
		isLoading,
		error,
		profileName,
		settingsSummary,
		onParsed,
		onError,
		onNewFile,
		onLoadingChange
	}: Props = $props();

	let selectedFile = $state.raw<File | null>(null);
	let contents = $state.raw<ImportFile | null>(null);
	let isDragging = $state(false);
	let fileInput = $state<HTMLInputElement>();

	// Asked once, before the first CV upload (legal/special-categories.ts).
	const consent = $derived(page.data.specialCategoriesConsent ?? null);
	let consentTicked = $state(false);

	const displayError = $derived(
		error || (contents?.kind === 'unreadable' ? contents.reason : null)
	);
	// A CV and search settings go into a profile that is there already.
	const needsProfile = $derived(
		profileName === null && (contents?.kind === 'cv' || contents?.kind === 'settings')
	);

	async function setFile(file: File) {
		onNewFile();
		selectedFile = file;
		contents = null;
		const found = await readImportFile(file);
		if (selectedFile === file) contents = found;
	}

	function clearFile() {
		selectedFile = null;
		contents = null;
		if (fileInput) fileInput.value = '';
	}

	function handleFileSelect(event: Event) {
		const file = (event.target as HTMLInputElement).files?.[0];
		if (file) setFile(file);
	}

	function handleDrop(event: DragEvent) {
		event.preventDefault();
		isDragging = false;
		const file = event.dataTransfer?.files?.[0];
		if (file) setFile(file);
	}

	async function readCv() {
		if (!selectedFile) return;

		onLoadingChange(true);
		onError(null);

		try {
			const formData = new FormData();
			formData.append('file', selectedFile);
			if (consent && consentTicked) {
				formData.append('special_categories_consent', consent.version);
			}

			const response = await fetch('/api/resume/parse', { method: 'POST', body: formData });

			if (!response.ok) {
				let message = 'Upload failed';
				try {
					const errorData = await response.json();
					message = errorData.message || errorData.error || message;
				} catch {
					// response wasn't JSON
				}
				onError(message);
				return;
			}

			const result = await response.json();
			if (result.success && result.parsedData) onParsed(result.parsedData as ResumeData);
			else onError("We couldn't read this file.");
		} catch {
			onError('Upload failed');
		} finally {
			onLoadingChange(false);
		}
	}
</script>

<Card padding="responsive">
	<div class="space-y-4">
		{#if settingsSummary}
			<SettingsImportResult summary={settingsSummary} />
		{/if}

		{#if displayError}
			<div
				role="alert"
				class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4"
			>
				<p class="text-sm text-[var(--dash-error)]">{displayError}</p>
			</div>
		{/if}

		<div
			role="group"
			aria-label="File to import"
			ondrop={handleDrop}
			ondragover={(e) => {
				e.preventDefault();
				isDragging = true;
			}}
			ondragleave={() => (isDragging = false)}
			class="relative rounded-lg border-2 border-dashed text-center transition-colors focus-within:border-[var(--dash-primary)] {selectedFile
				? 'p-4'
				: 'p-6 sm:p-12'} {isDragging
				? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/5'
				: 'border-[var(--dash-border)] hover:border-[var(--dash-primary)]/50'}"
		>
			<input
				bind:this={fileInput}
				type="file"
				aria-label="Choose a file to import"
				accept=".pdf,.docx,.json,.zip,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/json,application/zip"
				onchange={handleFileSelect}
				class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
			/>
			{#if selectedFile}
				<div class="flex items-center justify-center gap-3">
					<FontAwesomeIcon icon={faFile} class="h-6 w-6 text-[var(--dash-primary)]" />
					<p class="min-w-0 truncate text-sm font-medium text-[var(--dash-text)] sm:text-base">
						{selectedFile.name}
					</p>
					<!-- Above the file input, which covers the whole box. -->
					<button
						type="button"
						onclick={clearFile}
						class="relative z-10 rounded p-1 transition-colors hover:bg-[var(--dash-bg)]"
						aria-label="Remove file"
					>
						<FontAwesomeIcon icon={faTimes} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
					</button>
				</div>
			{:else}
				<FontAwesomeIcon
					icon={faCloudUploadAlt}
					class="mx-auto mb-3 h-12 w-12 text-[var(--dash-text-muted)] sm:mb-4 sm:h-16 sm:w-16"
				/>
				<p class="mb-1 text-sm font-medium text-[var(--dash-text)] sm:text-base">
					Drop your file here, or click to choose one
				</p>
				<p class="text-xs text-[var(--dash-text-secondary)] sm:text-sm">
					Your CV, or anything you exported from Smart Job Seeker
				</p>
			{/if}
		</div>

		{#if needsProfile}
			<p class="text-sm text-[var(--dash-text)]">
				You have no profile yet.
				<a
					href={resolve('/(app)/profile/create')}
					class="text-[var(--dash-primary)] hover:underline"
				>
					Create one from your CV
				</a>
				first.
			</p>
		{:else if contents?.kind === 'cv'}
			<SpecialCategoriesCheckbox {consent} bind:checked={consentTicked} required={false} />
			<div class="flex items-center justify-end gap-3">
				<span class="text-xs text-[var(--dash-text-secondary)]">
					You pick what to add to your profile next
				</span>
				<button
					type="button"
					onclick={readCv}
					disabled={isLoading || (!!consent && !consentTicked)}
					class="flex flex-shrink-0 items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
				>
					{#if isLoading}
						<Spinner size="w-4 h-4" />
						Reading your CV...
					{:else}
						Continue
					{/if}
				</button>
			</div>
		{:else if selectedFile && contents?.kind === 'export'}
			{#key selectedFile}
				<ExportFileForm file={selectedFile} {contents} {profileName} {onParsed} {onError} />
			{/key}
		{:else if selectedFile && contents?.kind === 'settings' && profileName !== null}
			{#key selectedFile}
				<SettingsFileForm
					file={selectedFile}
					contents={contents.data}
					{profileName}
					onDone={clearFile}
					{onError}
				/>
			{/key}
		{/if}
	</div>
</Card>
