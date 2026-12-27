<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faCopy, faEye, faLink } from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../components/SectionHeader.svelte';
	import { resolve } from '$app/paths';
	import EmptyState from '../components/EmptyState.svelte';
	import ItemCard from '../components/ItemCard.svelte';
	import ProfileUrlCard from './ProfileUrlCard.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const FORMAT_LABELS: Record<string, string> = {
		resume: 'Resume',
		cv: 'CV',
		portfolio: 'Portfolio'
	};

	// A portfolio is a site, not a document: there is no PDF of it, and the
	// server renders the site rather than redirecting to a route that does not
	// exist. The picker says so instead of letting someone choose a combination
	// that quietly does something else.
	const pdfAllowed = (format: string) => format !== 'portfolio';

	// Switching to portfolio with PDF already chosen would leave a pair the
	// picker itself no longer offers; snap it back rather than disable the
	// option under a selected value.
	$effect(() => {
		if (!pdfAllowed(newFormat) && newViewMode === 'pdf') newViewMode = 'html';
	});

	let tokens = $derived(data.tokens);
	let versions = $derived(data.versions);
	let showAddForm = $state(false);
	let copiedId = $state<number | null>(null);

	// Form states for new entry
	let newName = $state('');
	let newNotes = $state('');
	let newVersion = $state('');
	let newFormat = $state('resume');
	let newViewMode = $state('html');
	let newVisitLimit = $state('');
	let newExpiresAt = $state('');

	function getPrivateLinkUrl(token: string): string {
		return `${window.location.origin}/p/${data.profileSlug}/s/${token}`;
	}

	async function copyToClipboard(token: string, id: number) {
		try {
			await navigator.clipboard.writeText(getPrivateLinkUrl(token));
			copiedId = id;
			setTimeout(() => {
				copiedId = null;
			}, 2000);
		} catch {
			console.error('Failed to copy');
		}
	}

	function isExpired(expiresAt: Date | string | null): boolean {
		if (!expiresAt) return false;
		const d = typeof expiresAt === 'string' ? new Date(expiresAt) : expiresAt;
		return d < new Date();
	}

	function resetAddForm() {
		showAddForm = false;
		newName = '';
		newNotes = '';
		newVersion = '';
		newFormat = 'resume';
		newViewMode = 'html';
		newVisitLimit = '';
		newExpiresAt = '';
	}

	function handleAddSubmit() {
		return async ({
			result,
			update
		}: {
			result: { type: string };
			update: () => Promise<void>;
		}) => {
			await update();
			if (result.type === 'success') {
				resetAddForm();
			}
		};
	}
</script>

<svelte:head>
	<title>Share Links - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<SectionHeader
		title="Share Links"
		icon={faLink}
		showAddButton={!showAddForm && tokens.length > 0 && versions.length > 0}
		addLabel="Create Link"
		onAdd={() => (showAddForm = true)}
	/>

	<p class="text-sm text-[var(--dash-text-secondary)]">
		A private link is for one recipient: it can expire, count its views, and be revoked.
		<a
			href={resolve('/(site)/guide/[slug]', { slug: 'sharing-your-cv' })}
			class="text-[var(--dash-primary)] hover:underline"
		>
			Read the guide
		</a>.
	</p>

	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	<!-- No Versions Warning -->
	{#if versions.length === 0}
		<EmptyState
			icon={faLink}
			title="No resume versions available"
			description="Create a resume version first before creating private links. Share links allow you to share your resume with specific people and track views."
			actionLabel="Create Resume Version"
			onAction={() => {
				window.location.href = '/profile/resume';
			}}
		/>
	{:else}
		<!-- Add Form -->
		{#if showAddForm}
			<form
				method="POST"
				action="?/create"
				use:enhance={handleAddSubmit}
				class="rounded-lg border border-[var(--dash-primary)] bg-[var(--dash-card)] p-4"
			>
				<h3 class="mb-4 font-medium text-[var(--dash-text)]">Create Private Link</h3>
				<div class="space-y-4">
					<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
						<div>
							<label for="new-name" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
								Name
							</label>
							<input
								type="text"
								id="new-name"
								name="name"
								bind:value={newName}
								placeholder="e.g., For Company X"
								class="w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
							/>
						</div>

						<div>
							<label
								for="new-version"
								class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
							>
								Version <span class="text-[var(--dash-error)]">*</span>
							</label>
							<select
								id="new-version"
								name="profile_version"
								bind:value={newVersion}
								required
								class="w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
							>
								<option value="">Select a version</option>
								{#each versions as version (version.id)}
									<option value={version.id}>{version.name || version.slug || 'Untitled'}</option>
								{/each}
							</select>
						</div>
					</div>

					<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
						<div>
							<label
								for="new-format"
								class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
							>
								Format <span class="text-[var(--dash-error)]">*</span>
							</label>
							<select
								id="new-format"
								name="format"
								bind:value={newFormat}
								required
								class="w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
							>
								<option value="resume">Resume (compact)</option>
								<option value="cv">CV (full)</option>
								<option value="portfolio">Portfolio (site)</option>
							</select>
						</div>

						<div>
							<label
								for="new-view-mode"
								class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
							>
								View Mode <span class="text-[var(--dash-error)]">*</span>
							</label>
							<select
								id="new-view-mode"
								name="view_mode"
								bind:value={newViewMode}
								required
								class="w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
							>
								<option value="html">HTML (web page)</option>
								<option value="pdf" disabled={!pdfAllowed(newFormat)}>PDF (download)</option>
							</select>
						</div>

						<div>
							<label
								for="new-visit-limit"
								class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
							>
								Visit Limit
							</label>
							<input
								type="number"
								id="new-visit-limit"
								name="visit_limit"
								bind:value={newVisitLimit}
								min="1"
								placeholder="Unlimited"
								class="w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
							/>
							<p class="mt-1 text-xs text-[var(--dash-text-secondary)]">
								Leave empty for unlimited views
							</p>
						</div>

						<div>
							<label
								for="new-expires-at"
								class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
							>
								Expires On
							</label>
							<input
								type="date"
								id="new-expires-at"
								name="expires_at"
								bind:value={newExpiresAt}
								class="w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
							/>
							<p class="mt-1 text-xs text-[var(--dash-text-secondary)]">
								Leave empty for no expiration
							</p>
						</div>
					</div>

					<div>
						<label for="new-notes" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							Notes
						</label>
						<textarea
							id="new-notes"
							name="notes"
							bind:value={newNotes}
							rows={2}
							placeholder="Private notes about this private link..."
							class="w-full resize-y rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						></textarea>
					</div>
				</div>

				<div class="mt-4 flex justify-end gap-2">
					<button
						type="button"
						onclick={resetAddForm}
						class="rounded-lg border border-[var(--dash-border)] px-4 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
					>
						Cancel
					</button>
					<button
						type="submit"
						class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
					>
						Create Link
					</button>
				</div>
			</form>
		{/if}

		<!-- Tokens List -->
		{#if tokens.length === 0 && !showAddForm}
			<EmptyState
				icon={faLink}
				title="No private links yet"
				description="Create shareable links for your resume versions. Track who views your resume and set expiration dates or view limits."
				actionLabel="Create First Link"
				onAction={() => (showAddForm = true)}
			/>
		{:else if tokens.length > 0}
			<div class="space-y-3">
				{#each tokens as token (token.id)}
					{@const expired = isExpired(token.expires_at)}
					{@const limitReached = token.visit_limit && token.visit_count >= token.visit_limit}
					<ItemCard
						id={token.id}
						href={resolve('/(app)/profile/share/[id]', { id: String(token.id) })}
						icon={faLink}
						iconColor={token.status === 'archived' || expired || limitReached
							? 'text-[var(--dash-text-muted)]'
							: 'text-[var(--dash-success)]'}
					>
						{#snippet title()}
							{token.name || 'Unnamed Link'}
						{/snippet}

						{#snippet badges()}
							{#if token.status === 'archived'}
								<span
									class="rounded-full bg-[var(--dash-bg)] px-2 py-0.5 text-xs text-[var(--dash-text-muted)]"
								>
									Disabled
								</span>
							{:else if expired}
								<span
									class="rounded-full bg-[var(--dash-error-light)] px-2 py-0.5 text-xs text-[var(--dash-error)]"
								>
									Expired
								</span>
							{:else if limitReached}
								<span
									class="rounded-full bg-[var(--dash-warning-light)] px-2 py-0.5 text-xs text-[var(--dash-warning)]"
								>
									Limit Reached
								</span>
							{:else}
								<span
									class="rounded-full bg-[var(--dash-success-light)] px-2 py-0.5 text-xs text-[var(--dash-success)]"
								>
									Active
								</span>
							{/if}
						{/snippet}

						{#snippet subtitle()}
							{token.version?.name || token.version?.slug || 'Unknown version'}
							<span class="mx-1">•</span>
							{FORMAT_LABELS[token.format ?? 'resume'] ?? token.format}
							<span class="mx-1">•</span>
							{token.view_mode === 'pdf' ? 'PDF' : 'HTML'}
							<span class="mx-1">•</span>
							<FontAwesomeIcon icon={faEye} class="h-3 w-3" />
							{token.visit_count} view{token.visit_count !== 1 ? 's' : ''}
							{#if token.visit_limit}
								/ {token.visit_limit}
							{/if}
						{/snippet}

						{#snippet headerActions()}
							<button
								type="button"
								onclick={() => copyToClipboard(token.token, token.id)}
								class="cursor-pointer p-1.5 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
								aria-label="Copy link"
							>
								<FontAwesomeIcon
									icon={copiedId === token.id ? faCheck : faCopy}
									class="h-4 w-4 {copiedId === token.id ? 'text-green-600' : ''}"
								/>
							</button>
						{/snippet}
					</ItemCard>
				{/each}
			</div>
		{/if}
	{/if}

	<ProfileUrlCard profileId={data.profileId} slug={data.profileSlug} />
</div>
