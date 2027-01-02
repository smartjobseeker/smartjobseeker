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

	// The consent to sensitive details: ticking or unticking it asks first.
	const consentGiven = $derived(!!data.specialCategories?.givenAt);
	let confirmingConsent = $state(false);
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

	{#if data.specialCategories}
		<Card padding="lg">
			<div class="space-y-2">
				<p class="text-sm font-medium text-[var(--dash-text)]">
					Sensitive details in your documents
				</p>
				<form
					bind:this={consentForm}
					method="POST"
					action={consentGiven ? '?/withdrawSpecialCategories' : '?/giveSpecialCategories'}
					use:enhance={() => {
						consentError = '';
						return async ({ result, update }) => {
							if (result.type === 'success') await update({ reset: false });
							else consentError = 'That could not be saved. Please try again.';
						};
					}}
				>
					<label
						class="flex items-start gap-2 text-xs text-[var(--dash-text-secondary)] {data.adminUser
							? 'opacity-60'
							: 'cursor-pointer'}"
					>
						<!-- A click only asks: the box changes once the dialog is confirmed. -->
						<input
							type="checkbox"
							checked={consentGiven}
							disabled={!!data.adminUser}
							onclick={(e) => {
								e.preventDefault();
								confirmingConsent = true;
							}}
							class="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-[var(--dash-border-input)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
						/>
						<span>{data.specialCategories.text}</span>
					</label>
				</form>
				{#if consentError}
					<p class="text-xs text-[var(--dash-error)]">{consentError}</p>
				{/if}
				<p class="text-xs text-[var(--dash-text-muted)]">
					{#if data.specialCategories.givenAt}
						You agreed on {formatDate(data.specialCategories.givenAt, {
							timezone: data.userTimezone
						})}.
					{:else}
						Needed before you can upload a CV or a document.
					{/if}
				</p>
			</div>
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
	isOpen={confirmingConsent}
	title={consentGiven ? 'Withdraw your consent?' : 'Give your consent?'}
	message={consentGiven
		? 'You will be asked again before your next CV or document upload. What you already uploaded stays until you delete it.'
		: 'You agree that SJS keeps the sensitive details in your CV and documents and has AI services read them, as the text beside the box says.'}
	confirmLabel={consentGiven ? 'Withdraw' : 'I agree'}
	variant={consentGiven ? 'destructive' : 'primary'}
	onCancel={() => (confirmingConsent = false)}
	onConfirm={() => {
		confirmingConsent = false;
		consentForm?.requestSubmit();
	}}
/>
