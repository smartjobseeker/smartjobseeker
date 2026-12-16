<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faCheck, faLink, faTrash } from '@fortawesome/free-solid-svg-icons';
	import ConfirmModal from '../../components/ConfirmModal.svelte';
	import Card from '../../../components/Card.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let token = $derived(data.token);
	let versions = $derived(data.versions);

	// The form starts from the link as loaded, once: after a save the page's
	// data reloads, and what the form holds is what was just saved.
	const loaded = untrack(() => data.token);
	let editName = $state(loaded.name || '');
	let editNotes = $state(loaded.notes || '');
	let editVersion = $state(loaded.profile_version?.toString() || '');
	let editFormat = $state(loaded.format || 'resume');
	let editViewMode = $state(loaded.view_mode || 'html');
	let editVisitLimit = $state(loaded.visit_limit?.toString() || '');
	let editExpiresAt = $state(
		loaded.expires_at ? new Date(loaded.expires_at).toISOString().split('T')[0] : ''
	);
	let editStatus = $state(loaded.status || 'published');

	let saving = $state(false);
	let saved = $state(false);
	let copied = $state(false);
	let showDeleteConfirm = $state(false);

	// A portfolio is a site, not a document: there is no PDF of it. See the list.
	const pdfAllowed = (format: string) => format !== 'portfolio';
	$effect(() => {
		if (!pdfAllowed(editFormat) && editViewMode === 'pdf') editViewMode = 'html';
	});

	let shareUrl = $derived(
		typeof window === 'undefined'
			? ''
			: `${window.location.origin}/p/${data.profileSlug}/s/${token.token}`
	);

	function formatDate(date: Date | string | null): string {
		if (!date) return '';
		const d = typeof date === 'string' ? new Date(date) : date;
		return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
	}

	function formatDateTime(date: Date | string | null): string {
		if (!date) return 'Never';
		const d = typeof date === 'string' ? new Date(date) : date;
		return d.toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	async function copyLink() {
		try {
			await navigator.clipboard.writeText(shareUrl);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			console.error('Failed to copy');
		}
	}

	const inputClass =
		'w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none';
</script>

<svelte:head>
	<title>{token.name || 'Share Link'} - Share Links - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<div class="flex items-center gap-4">
		<a
			href={resolve('/(app)/profile/share')}
			class="flex items-center gap-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-4 w-4" />
			<span class="text-sm">All Share Links</span>
		</a>
	</div>

	<div class="flex items-center gap-4">
		<div class="flex h-12 w-12 items-center justify-center rounded-lg bg-[var(--dash-bg)]">
			<FontAwesomeIcon icon={faLink} class="h-6 w-6 text-[var(--dash-primary)]" />
		</div>
		<div>
			<h1 class="text-2xl font-bold text-[var(--dash-text)]">Edit Share Link</h1>
			<p class="text-[var(--dash-text-secondary)]">
				{token.name || 'Unnamed Link'}
				- {token.version?.name || token.version?.slug || 'Unknown version'}
			</p>
		</div>
	</div>

	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	<Card padding="lg">
		<h2 class="mb-4 text-lg font-semibold text-[var(--dash-text)]">Link</h2>
		<div class="flex items-center gap-2 rounded-lg bg-[var(--dash-bg)] p-2">
			<code class="flex-1 truncate text-sm text-[var(--dash-text)]">{shareUrl}</code>
			<button
				type="button"
				onclick={copyLink}
				class="inline-flex items-center gap-1.5 rounded bg-[var(--dash-primary)] px-3 py-1 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
			>
				{#if copied}<FontAwesomeIcon icon={faCheck} class="h-3 w-3" />{/if}
				{copied ? 'Copied!' : 'Copy'}
			</button>
		</div>

		<div class="mt-4 grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
			<div>
				<p class="text-[var(--dash-text-secondary)]">Views</p>
				<p class="font-medium text-[var(--dash-text)]">
					{token.visit_count}
					{#if token.visit_limit}
						/ {token.visit_limit}
					{/if}
				</p>
			</div>
			<div>
				<p class="text-[var(--dash-text-secondary)]">Created</p>
				<p class="font-medium text-[var(--dash-text)]">{formatDate(token.date_created)}</p>
			</div>
			<div>
				<p class="text-[var(--dash-text-secondary)]">Expires</p>
				<p class="font-medium text-[var(--dash-text)]">
					{token.expires_at ? formatDate(token.expires_at) : 'Never'}
				</p>
			</div>
			<div>
				<p class="text-[var(--dash-text-secondary)]">Last Accessed</p>
				<p class="font-medium text-[var(--dash-text)]">
					{formatDateTime(token.last_accessed_at)}
				</p>
			</div>
		</div>
	</Card>

	<Card padding="lg">
		<h2 class="mb-4 text-lg font-semibold text-[var(--dash-text)]">Settings</h2>
		<form
			method="POST"
			action="?/update"
			use:enhance={() => {
				saving = true;
				saved = false;
				return async ({ result, update }) => {
					await update({ reset: false });
					saving = false;
					saved = result.type === 'success';
				};
			}}
			oninput={() => (saved = false)}
		>
			<div class="space-y-4">
				<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
					<div>
						<label for="edit-name" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							Name
						</label>
						<input
							type="text"
							id="edit-name"
							name="name"
							bind:value={editName}
							class={inputClass}
						/>
					</div>

					<div>
						<label for="edit-status" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							Status
						</label>
						<select id="edit-status" name="status" bind:value={editStatus} class={inputClass}>
							<option value="published">Active</option>
							<option value="archived">Disabled</option>
						</select>
					</div>

					<div>
						<label
							for="edit-version"
							class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
						>
							Version
						</label>
						<select
							id="edit-version"
							name="profile_version"
							bind:value={editVersion}
							class={inputClass}
						>
							{#each versions as version (version.id)}
								<option value={version.id.toString()}>
									{version.name || version.slug || 'Untitled'}
								</option>
							{/each}
						</select>
					</div>

					<div>
						<label for="edit-format" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							Format
						</label>
						<select id="edit-format" name="format" bind:value={editFormat} class={inputClass}>
							<option value="resume">Resume (compact)</option>
							<option value="cv">CV (full)</option>
							<option value="portfolio">Portfolio (site)</option>
						</select>
					</div>

					<div>
						<label
							for="edit-view-mode"
							class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
						>
							View Mode
						</label>
						<select
							id="edit-view-mode"
							name="view_mode"
							bind:value={editViewMode}
							class={inputClass}
						>
							<option value="html">HTML (web page)</option>
							<option value="pdf" disabled={!pdfAllowed(editFormat)}>PDF (download)</option>
						</select>
					</div>

					<div>
						<label
							for="edit-visit-limit"
							class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
						>
							Visit Limit
						</label>
						<input
							type="number"
							id="edit-visit-limit"
							name="visit_limit"
							bind:value={editVisitLimit}
							min="1"
							placeholder="Unlimited"
							class={inputClass}
						/>
					</div>

					<div>
						<label
							for="edit-expires-at"
							class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
						>
							Expires On
						</label>
						<input
							type="date"
							id="edit-expires-at"
							name="expires_at"
							bind:value={editExpiresAt}
							class={inputClass}
						/>
					</div>
				</div>

				<div>
					<label for="edit-notes" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
						Notes
					</label>
					<textarea
						id="edit-notes"
						name="notes"
						bind:value={editNotes}
						rows={3}
						placeholder="Private notes about this link..."
						class="{inputClass} resize-y"></textarea>
				</div>
			</div>

			<div class="mt-4 flex items-center justify-end gap-3">
				{#if saved}
					<span class="text-sm text-[var(--dash-success)]">Saved</span>
				{/if}
				<button
					type="submit"
					disabled={saving}
					class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-70"
				>
					{saving ? 'Saving...' : 'Save'}
				</button>
			</div>
		</form>
	</Card>

	<Card padding="lg">
		<div class="space-y-3">
			<div class="mb-2 flex items-center gap-2">
				<FontAwesomeIcon icon={faTrash} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
				<h2 class="text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">
					Danger Zone
				</h2>
			</div>
			<p class="text-sm text-[var(--dash-text-secondary)]">
				Delete this link. Anyone who has it will no longer be able to open your resume. To stop it
				for now and keep its history, set its status to Disabled instead.
			</p>
			<button
				type="button"
				onclick={() => (showDeleteConfirm = true)}
				class="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-500 transition-colors hover:border-red-500/50 hover:bg-red-500/20"
			>
				<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />
				Delete Link
			</button>
		</div>
	</Card>
</div>

<ConfirmModal
	isOpen={showDeleteConfirm}
	title="Delete Private Link"
	message="Are you sure you want to delete this private link? Anyone with the link will no longer be able to access your resume. This action cannot be undone."
	confirmLabel="Delete"
	onCancel={() => (showDeleteConfirm = false)}
	onConfirm={() => {
		showDeleteConfirm = false;
		const form = document.createElement('form');
		form.method = 'POST';
		form.action = '/profile/share?/delete';
		const input = document.createElement('input');
		input.type = 'hidden';
		input.name = 'id';
		input.value = String(token.id);
		form.appendChild(input);
		document.body.appendChild(form);
		form.submit();
	}}
/>
