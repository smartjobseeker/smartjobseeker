<script lang="ts">
	import type { PageData } from './$types';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faExternalLinkAlt, faFileContract } from '@fortawesome/free-solid-svg-icons';
	import { formatDate } from '#lib/format-date.ts';
	import Card from '../../components/Card.svelte';
	import ConfirmModal from '../../profile/components/ConfirmModal.svelte';

	let { data }: { data: PageData } = $props();

	// The consent to sensitive details. It is given beside an upload; here it is
	// only taken back, so there is nothing to show before that.
	const consentGivenAt = $derived(data.specialCategories?.givenAt);
	let confirmingWithdrawal = $state(false);
	let consentError = $state('');
	let consentForm = $state<HTMLFormElement>();
</script>

<svelte:head>
	<title>Terms & Privacy - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<!-- The only place after signup that links the terms and the privacy policy. -->
	{#if data.legal}
		<Card padding="lg">
			<div class="flex items-start gap-3">
				<FontAwesomeIcon
					icon={faFileContract}
					class="mt-1 h-5 w-5 flex-shrink-0 text-[var(--dash-text-muted)]"
				/>
				<div class="space-y-2">
					<div class="flex flex-wrap gap-2">
						<a href={resolve('terms')} target="_blank" rel="noopener" class="dash-link-ext">
							Terms of service
							<FontAwesomeIcon icon={faExternalLinkAlt} class="h-3 w-3" />
						</a>
						<a href={resolve('privacy')} target="_blank" rel="noopener" class="dash-link-ext">
							Privacy policy
							<FontAwesomeIcon icon={faExternalLinkAlt} class="h-3 w-3" />
						</a>
					</div>
					{#if data.legal.acceptedAt}
						<p class="text-xs text-[var(--dash-text-muted)]">
							You accepted the terms on {formatDate(data.legal.acceptedAt, {
								timezone: data.userTimezone
							})} (version {data.legal.acceptedVersion ?? data.legal.currentVersion}).
							{#if data.legal.acceptedVersion && data.legal.acceptedVersion !== data.legal.currentVersion}
								They have changed since; the current version is {data.legal.currentVersion}.
							{/if}
						</p>
					{/if}
				</div>
			</div>
		</Card>
	{/if}

	{#if data.specialCategories && consentGivenAt}
		<Card padding="lg">
			<form
				bind:this={consentForm}
				method="POST"
				action="?/withdrawSpecialCategories"
				class="space-y-2"
				use:enhance={() => {
					consentError = '';
					return async ({ result, update }) => {
						if (result.type === 'success') await update({ reset: false });
						else consentError = 'That could not be saved. Please try again.';
					};
				}}
			>
				<p class="text-sm font-medium text-[var(--dash-text)]">
					Sensitive details in your documents
				</p>
				<!-- The present wording, which the line below says when it is not the one they agreed to. -->
				<blockquote
					class="border-l-2 border-[var(--dash-border)] pl-3 text-sm text-[var(--dash-text-secondary)]"
				>
					{data.specialCategories.text}
				</blockquote>
				<p class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--dash-text-muted)]">
					<span>
						{#if data.specialCategories.earlier}
							You agreed to an earlier wording of this on {formatDate(consentGivenAt, {
								timezone: data.userTimezone
							})}. We ask again at your next upload.
						{:else}
							You agreed to this on {formatDate(consentGivenAt, { timezone: data.userTimezone })}.
						{/if}
					</span>
					<a
						href="{resolve('privacy')}#sensitive-details"
						target="_blank"
						rel="noopener"
						class="text-[var(--dash-primary)] hover:underline"
					>
						Why we ask
					</a>
					{#if !data.adminUser}
						<button
							type="button"
							onclick={() => (confirmingWithdrawal = true)}
							class="text-[var(--dash-primary)] hover:underline"
						>
							Take back
						</button>
					{/if}
				</p>
				{#if consentError}
					<p class="text-xs text-[var(--dash-error)]" role="alert">{consentError}</p>
				{/if}
			</form>
		</Card>
	{/if}

	<Card padding="lg">
		<a
			href={resolve('data/delete')}
			class="text-sm font-medium text-[var(--dash-error)] hover:underline"
		>
			Delete your account
		</a>
		<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
			Deletes your account and all your profiles. You confirm it on the next page.
		</p>
	</Card>
</div>

<ConfirmModal
	isOpen={confirmingWithdrawal}
	title="Take back your consent?"
	message="We ask again before your next CV or document upload. What you already uploaded stays, and the AI can still read it, until you delete it."
	confirmLabel="Take back"
	onCancel={() => (confirmingWithdrawal = false)}
	onConfirm={() => {
		confirmingWithdrawal = false;
		consentForm?.requestSubmit();
	}}
>
	<p class="text-sm text-[var(--dash-text-secondary)]">
		Documents are on the Materials tab of each role and project, under
		<a href={resolve('profile/work-experience')} class="text-[var(--dash-primary)] hover:underline">
			Experience
		</a>
		and
		<a href={resolve('profile/side-projects')} class="text-[var(--dash-primary)] hover:underline">
			Side Projects
		</a>. What came from your CV is in the texts of your profile.
	</p>
</ConfirmModal>
