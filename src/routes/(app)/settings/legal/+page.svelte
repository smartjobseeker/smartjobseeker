<script lang="ts">
	import type { PageData } from './$types';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faExternalLinkAlt, faFileContract } from '@fortawesome/free-solid-svg-icons';
	import { formatDate } from '#lib/format-date.ts';
	import { forgetVisits } from '#lib/tools/analytics.ts';
	import Card from '../../components/Card.svelte';
	import ConfirmModal from '../../profile/components/ConfirmModal.svelte';

	let { data }: { data: PageData } = $props();

	// Follows the load after a save.
	const visitsLinked = $derived(data.analyticsConsentedAt !== null);
	// Ticking or unticking it asks first too.
	let confirmingLink = $state(false);
	let linkForm = $state<HTMLFormElement>();
	let linkSaving = $state(false);
	let linkMessage = $state<{ text: string; failed: boolean } | null>(null);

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
		<form
			bind:this={linkForm}
			method="POST"
			action="?/analytics"
			class="space-y-2"
			use:enhance={({ formData }) => {
				const on = formData.get('enabled') === 'on';
				linkSaving = true;
				linkMessage = null;
				return async ({ result, update }) => {
					const saved = result.type === 'success';
					// In this browser at once; what other ones linked goes after 30 days.
					if (saved && !on) forgetVisits();
					if (saved) await update({ reset: false });
					linkSaving = false;
					linkMessage = {
						failed: !saved,
						text: !saved
							? 'That could not be saved. Please try again.'
							: on
								? 'Saved. Your visits are linked from your next page load.'
								: 'Saved. Visits from this browser are no longer linked to your account.'
					};
				};
			}}
		>
			<p class="text-sm font-medium text-[var(--dash-text)]">Page statistics</p>
			<!-- What saving changes it to: the box itself keeps showing what is saved. -->
			<input type="hidden" name="enabled" value={visitsLinked ? 'off' : 'on'} />
			<label
				class="flex items-start gap-2 text-xs text-[var(--dash-text-secondary)] {data.adminUser
					? 'opacity-60'
					: 'cursor-pointer'}"
			>
				<input
					type="checkbox"
					checked={visitsLinked}
					disabled={linkSaving || !!data.adminUser}
					onclick={(e) => {
						e.preventDefault();
						confirmingLink = true;
					}}
					class="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-[var(--dash-border-input)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
				/>
				<span>Link my visits to my account in Smart Job Seeker's own statistics.</span>
			</label>
			<p class="text-xs text-[var(--dash-text-muted)]">
				We count which pages people open, to see how the app is used. With this on, we can also see
				which visits are yours, for 30 days. It stays on until you turn it off. We don't share any
				of this with anyone.
			</p>
			{#if linkMessage}
				<p
					class="text-xs {linkMessage.failed
						? 'text-[var(--dash-error)]'
						: 'text-[var(--dash-text-muted)]'}"
				>
					{linkMessage.text}
				</p>
			{/if}
		</form>
	</Card>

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

<ConfirmModal
	isOpen={confirmingLink}
	title={visitsLinked ? 'Stop linking your visits?' : 'Link your visits to your account?'}
	message={visitsLinked
		? 'We can no longer see which visits from this browser were yours. If you used other browsers or devices, their link is deleted within 30 days.'
		: 'From your next page load, we can see which visits are yours. That can include visits from earlier this month. It stays on until you turn it off.'}
	confirmLabel={visitsLinked ? 'Stop linking' : 'Link my visits'}
	variant="primary"
	onCancel={() => (confirmingLink = false)}
	onConfirm={() => {
		confirmingLink = false;
		linkForm?.requestSubmit();
	}}
/>
