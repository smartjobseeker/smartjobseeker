<script lang="ts">
	import { authClient } from '#lib/auth-client.ts';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import Spinner from '#lib/components/Spinner.svelte';
	import { track } from '#lib/tools/analytics.ts';
	import FeatureTeaserCard from '#lib/components/site/FeatureTeaserCard.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// Signup keeps the page the visitor was on its way to, so the card can
	// follow them there and the account lands on it at the end of onboarding.
	const signupQuery = $derived(data.wanted ? `?redirect=${encodeURIComponent(data.wanted)}` : '');
	// Arriving from the confirmation mail means the account exists: asking
	// them to create one would only send them round again.
	const offerSignup = $derived(data.registrationOpen && !data.verified);

	let email = $state('');
	let password = $state('');
	let error = $state('');
	let loading = $state(false);

	// Sign-in runs entirely in the client (better-auth has no server action
	// here), so before hydration the submit button has no handler. A click that
	// landed in that window triggered the browser's own form submission — a
	// plain POST to /login, a page route with no actions, which answers 405 and
	// drops the user on an error page. Gate the button on hydration instead:
	// $effect only runs client-side, so this stays false through SSR.
	//
	// prefer-writable-derived does not apply: there is nothing to derive from.
	// The effect is the signal — that it ran at all is the fact being recorded.
	// eslint-disable-next-line svelte/prefer-writable-derived
	let hydrated = $state(false);
	$effect(() => {
		hydrated = true;
	});

	async function handleSubmit(e: Event) {
		e.preventDefault();
		error = '';
		loading = true;

		try {
			const result = await authClient.signIn.email({
				email,
				password
			});

			if (result.error) {
				error = result.error.message || 'Login failed';
				return;
			}

			track('login_succeeded');

			// Redirect to the intended page or dashboard
			// The fallback is resolved; `redirectTo` is the ?redirect= param the login
			// page was reached with, so it is a runtime string and not a route id.
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			goto(data.redirectTo || resolve('home'));
		} catch (err) {
			error = err instanceof Error ? err.message : 'An error occurred';
		} finally {
			loading = false;
		}
	}
</script>

<svelte:head>
	<title>{data.teaser ? `${data.teaser.title} - ` : ''}Sign In - Smart Job Seeker</title>
</svelte:head>

{#snippet signupLink(label: string, classes: string)}
	<a
		href="{resolve('signup')}{signupQuery}"
		onclick={() => track('signup_cta_clicked', { from: data.teaser ? 'login_teaser' : 'login' })}
		class={classes}
	>
		{label}
	</a>
{/snippet}

<div
	class="flex min-h-screen items-center justify-center bg-[var(--dash-bg)] px-4 py-12 transition-colors sm:px-6 lg:px-8"
>
	<div
		class={data.teaser
			? 'grid w-full max-w-5xl items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:gap-16'
			: 'w-full max-w-md'}
	>
		{#if data.teaser}
			<FeatureTeaserCard teaser={data.teaser}>
				{#if offerSignup}
					<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
						{@render signupLink(
							'Create an account',
							'inline-flex items-center justify-center rounded-lg bg-[var(--dash-primary)] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--dash-primary-hover)]'
						)}
						<span class="text-sm text-[var(--dash-text-secondary)]">
							You'll need one to open {data.teaser.title}.
						</span>
					</div>
				{/if}
			</FeatureTeaserCard>
		{/if}

		<div class="w-full space-y-8">
			<div>
				<h2
					class="text-center text-3xl font-extrabold text-[var(--dash-text)] {data.teaser
						? 'lg:text-left lg:text-2xl'
						: 'mt-6'}"
				>
					{#if data.teaser}
						{data.verified ? 'Sign in to continue' : 'Already have an account?'}
					{:else}
						Sign in to your account
					{/if}
				</h2>
				{#if data.teaser}
					<p class="mt-2 text-center text-sm text-[var(--dash-text-secondary)] lg:text-left">
						Sign in and you'll go straight to {data.teaser.title}.
					</p>
				{/if}
			</div>

			{#if data.verified && data.verifyError}
				<div class="rounded-md bg-[var(--dash-error-light)] p-4">
					<p class="text-sm text-[var(--dash-error)]">
						That confirmation link has expired or was already used. Sign in, and if your address
						still needs confirming you'll be told how.
					</p>
				</div>
			{:else if data.verified}
				<div class="rounded-md bg-[var(--dash-success-light)] p-4">
					<p class="text-sm text-[var(--dash-success)]">
						Your email address is confirmed. Sign in to continue.
					</p>
				</div>
			{/if}
			<!-- No method="POST": submission is handled in JS, and a native POST here
	         would only ever 405. Without it a stray submit re-renders the page. -->
			<form class="mt-8 space-y-6" onsubmit={handleSubmit}>
				{#if error}
					<div class="rounded-md bg-red-50 p-4">
						<p class="text-sm text-red-700">{error}</p>
					</div>
				{/if}

				<div class="-space-y-px rounded-md shadow-sm">
					<div>
						<label for="email" class="sr-only">Email address</label>
						<input
							id="email"
							type="email"
							autocomplete="email"
							bind:value={email}
							required
							class="relative block w-full appearance-none rounded-none rounded-t-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] transition-colors focus:z-10 focus:border-[var(--dash-primary)] focus:ring-[var(--dash-primary)] focus:outline-none sm:text-sm"
							placeholder="Email address"
						/>
					</div>
					<div>
						<label for="password" class="sr-only">Password</label>
						<input
							id="password"
							type="password"
							autocomplete="current-password"
							bind:value={password}
							required
							class="relative block w-full appearance-none rounded-none rounded-b-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] transition-colors focus:z-10 focus:border-[var(--dash-primary)] focus:ring-[var(--dash-primary)] focus:outline-none sm:text-sm"
							placeholder="Password"
						/>
					</div>
				</div>

				<div class="flex items-center justify-between">
					<div class="text-sm">
						<a
							href={resolve('forgot-password')}
							class="font-medium text-[var(--dash-primary)] hover:opacity-80"
						>
							Forgot your password?
						</a>
					</div>
				</div>

				<div>
					<button
						type="submit"
						disabled={loading || !hydrated}
						class="group relative flex w-full justify-center rounded-md border border-transparent bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--dash-primary-hover)] focus:ring-2 focus:ring-[var(--dash-primary)] focus:ring-offset-2 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if loading}
							<Spinner size="w-4 h-4" class="mr-2" />
							Signing in...
						{:else}
							Sign in
						{/if}
					</button>
				</div>
			</form>

			<p class="text-center text-sm text-[var(--dash-text-muted)]">
				{#if offerSignup}
					New here?
					{@render signupLink(
						'Create an account',
						'font-medium text-[var(--dash-primary)] hover:opacity-80'
					)}
				{:else if !data.registrationOpen}
					Smart Job Seeker is currently in invite-only beta.
				{/if}
			</p>

			<p class="text-center text-xs text-[var(--dash-text-muted)]">
				<a class="underline" href={resolve('privacy')}>Privacy</a>
				&middot;
				<a class="underline" href={resolve('terms')}>Terms</a>
			</p>
		</div>
	</div>
</div>
