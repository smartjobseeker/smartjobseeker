<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import Spinner from '#lib/components/Spinner.svelte';
	import TermsCheckbox from '#lib/components/legal/TermsCheckbox.svelte';
	import TurnstileCheck from '../../TurnstileCheck.svelte';
	let { data, form }: { data: PageData; form: ActionData } = $props();

	let email = $state('');
	let password = $state('');
	let confirmPassword = $state('');
	let loading = $state(false);
	let acceptedTerms = $state(false);
	let turnstileToken = $state('');
	let turnstileCheck: TurnstileCheck | undefined = $state();

	const needsCheck = $derived(data.valid && !data.loggedIn && data.turnstileSiteKey !== null);

	function handleSubmit() {
		return async ({ update }: { update: () => Promise<void> }) => {
			await update();
			turnstileCheck?.reset();
			loading = false;
		};
	}
</script>

<svelte:head>
	<title>Device Invitation - Smart Job Seeker</title>
</svelte:head>

<div
	class="flex min-h-dvh items-start justify-center bg-[var(--dash-bg)] px-4 pt-16 pb-12 transition-colors sm:items-center sm:px-6 sm:py-12 lg:px-8"
>
	<div class="w-full max-w-md space-y-8">
		{#if !data.valid}
			<div class="text-center">
				<h2 class="mt-6 text-3xl font-extrabold text-[var(--dash-text)]">Invalid Invitation</h2>
				<p class="mt-4 text-[var(--dash-text-secondary)]">{data.error}</p>
				<a
					href={resolve('login')}
					class="mt-6 inline-block font-medium text-[var(--dash-primary)] hover:text-[var(--dash-primary-hover)]"
				>
					Go to login
				</a>
			</div>
		{:else}
			<div>
				<h2 class="mt-6 text-center text-3xl font-extrabold text-[var(--dash-text)]">
					{data.inviterName} invited you
				</h2>
				<p class="mt-2 text-center text-sm text-[var(--dash-text-secondary)]">
					Use <span class="font-medium text-[var(--dash-text)]">{data.deviceName}</span> to import jobs,
					with no setup on your end.
				</p>
				<p class="mt-2 text-center text-sm">
					<a
						href={resolve('/(site)/guide/[slug]', { slug: 'how-it-works' })}
						target="_blank"
						rel="noopener"
						class="text-[var(--dash-primary)] hover:underline"
					>
						New to Smart Job Seeker? See how it works →
					</a>
				</p>
			</div>

			<form
				method="POST"
				class="mt-8 space-y-6"
				use:enhance={() => {
					loading = true;
					return handleSubmit();
				}}
			>
				{#if form?.error}
					<div class="rounded-md bg-[var(--dash-error-light)] p-4">
						<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
					</div>
				{/if}

				{#if data.loggedIn}
					<p class="text-center text-sm text-[var(--dash-text-secondary)]">
						Accept to start using this device with your account.
					</p>
				{:else}
					<div class="space-y-4">
						<div>
							<label for="invite-email" class="block text-sm font-medium text-[var(--dash-text)]">
								Email
							</label>
							<input
								id="invite-email"
								name="email"
								type="email"
								autocomplete="email"
								bind:value={email}
								required
								class="mt-1 block w-full rounded-md border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] focus:border-[var(--dash-primary)] focus:ring-[var(--dash-primary)] focus:outline-none sm:text-sm"
								placeholder="you@example.com"
							/>
						</div>
						<div>
							<label
								for="invite-password"
								class="block text-sm font-medium text-[var(--dash-text)]"
							>
								Password
							</label>
							<input
								id="invite-password"
								name="password"
								type="password"
								autocomplete="new-password"
								bind:value={password}
								required
								minlength="8"
								class="mt-1 block w-full rounded-md border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] focus:border-[var(--dash-primary)] focus:ring-[var(--dash-primary)] focus:outline-none sm:text-sm"
								placeholder="At least 8 characters"
							/>
						</div>
						<div>
							<label
								for="invite-confirm-password"
								class="block text-sm font-medium text-[var(--dash-text)]"
							>
								Confirm password
							</label>
							<input
								id="invite-confirm-password"
								name="confirm_password"
								type="password"
								autocomplete="new-password"
								bind:value={confirmPassword}
								required
								minlength="8"
								class="mt-1 block w-full rounded-md border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] focus:border-[var(--dash-primary)] focus:ring-[var(--dash-primary)] focus:outline-none sm:text-sm"
								placeholder="Repeat your password"
							/>
						</div>
					</div>

					{#if data.termsVersion}
						<TermsCheckbox version={data.termsVersion} bind:checked={acceptedTerms} />
					{/if}

					{#if data.turnstileSiteKey}
						<TurnstileCheck
							siteKey={data.turnstileSiteKey}
							bind:token={turnstileToken}
							bind:this={turnstileCheck}
						/>
					{/if}
				{/if}

				<div>
					<button
						type="submit"
						disabled={loading ||
							(!data.loggedIn && data.termsVersion !== null && !acceptedTerms) ||
							(needsCheck && !turnstileToken)}
						class="flex w-full justify-center rounded-md border border-transparent bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--dash-primary-hover)] focus:ring-2 focus:ring-[var(--dash-primary)] focus:ring-offset-2 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if loading}
							<Spinner size="w-4 h-4" class="mr-2" />
							Accepting...
						{:else if data.loggedIn}
							Accept invitation
						{:else}
							Create account & accept
						{/if}
					</button>
				</div>
			</form>
		{/if}
	</div>
</div>
