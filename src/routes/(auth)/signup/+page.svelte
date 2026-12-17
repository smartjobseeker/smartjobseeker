<script lang="ts">
	import { authClient } from '#lib/auth-client.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { track } from '#lib/tools/analytics.ts';
	import TermsCheckbox from '#lib/components/legal/TermsCheckbox.svelte';
	import FeatureTeaserCard from '#lib/components/site/FeatureTeaserCard.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const wantedQuery = $derived(data.wanted ? `redirect=${encodeURIComponent(data.wanted)}` : '');

	// Where the confirmation link in the signup mail lands: the sign-in form,
	// saying the address is confirmed, still carrying the page the visitor was
	// on its way to. Without it better-auth sends the link to `/`, the front
	// page, which says nothing about what just happened.
	const confirmedURL = $derived(`/login?verified=1${wantedQuery ? `&${wantedQuery}` : ''}`);

	let name = $state('');
	let email = $state('');
	let password = $state('');
	let confirmPassword = $state('');
	let acceptedTerms = $state(false);
	// An instance that publishes no terms shows no box and asks for nothing.
	const mustAccept = $derived(data.termsVersion !== null);
	let error = $state('');
	let loading = $state(false);

	/**
	 * The Turnstile token, refreshed by the widget.
	 *
	 * This is a convenience, not the protection — the token is checked on the
	 * signup endpoint itself (see `hooks.before` in server/auth/better-auth.ts),
	 * so a caller that skips this page gets rejected there rather than here.
	 */
	let turnstileToken = $state('');
	let turnstileContainer: HTMLElement | undefined = $state();

	// A token is single-use and expires; Cloudflare's widget re-issues on its
	// own, but a failed submit must not leave a spent one sitting in state.
	function resetTurnstile() {
		turnstileToken = '';
		const turnstile = (window as unknown as { turnstile?: { reset: () => void } }).turnstile;
		turnstile?.reset();
	}

	onMount(() => {
		if (!data.turnstileEnabled) return;

		const render = () => {
			const turnstile = (
				window as unknown as {
					turnstile?: { render: (el: HTMLElement, opts: Record<string, unknown>) => void };
				}
			).turnstile;
			if (!turnstile || !turnstileContainer) return;
			turnstile.render(turnstileContainer, {
				sitekey: data.turnstileSiteKey,
				callback: (token: string) => (turnstileToken = token),
				'error-callback': () => (turnstileToken = ''),
				'expired-callback': () => (turnstileToken = '')
			});
		};

		if ((window as unknown as { turnstile?: unknown }).turnstile) {
			render();
			return;
		}
		const script = document.createElement('script');
		script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
		script.async = true;
		script.defer = true;
		script.onload = render;
		document.head.appendChild(script);
	});

	async function handleSubmit(e: Event) {
		e.preventDefault();
		error = '';

		if (password !== confirmPassword) {
			error = 'Passwords do not match';
			return;
		}

		loading = true;
		track('signup_submitted');

		try {
			const result = await authClient.signUp.email(
				{ name, email, password, callbackURL: confirmedURL },
				// Sent as a header rather than a body field: better-auth validates
				// the signup body against the user model, and a captcha nonce has no
				// business being on it.
				// The terms version travels the same way, and the endpoint refuses a
				// signup without the current one (auth/signup-gate.ts).
				{
					headers: {
						'x-turnstile-token': turnstileToken,
						...(acceptedTerms && data.termsVersion ? { 'x-terms-version': data.termsVersion } : {})
					}
				}
			);

			if (result.error) {
				// The code, never the message: a code is a small enumeration
				// (USER_ALREADY_EXISTS, a captcha refusal), a message is free text.
				track('signup_failed', { code: result.error.code || String(result.error.status) });
				error = result.error.message || 'Signup failed';
				resetTurnstile();
				return;
			}

			track('signup_completed');
			goto(resolve('signup/pending'));
		} catch (err) {
			track('signup_failed', { code: 'network' });
			error = err instanceof Error ? err.message : 'An error occurred';
			resetTurnstile();
		} finally {
			loading = false;
		}
	}
</script>

<svelte:head>
	<title>{data.teaser ? `${data.teaser.title} - ` : ''}Join - Smart Job Seeker</title>
</svelte:head>

<div
	class="flex min-h-dvh items-start justify-center bg-[var(--dash-bg)] px-4 pt-16 pb-12 transition-colors sm:items-center sm:px-6 sm:py-12 lg:px-8"
>
	<div
		class={data.teaser
			? 'grid w-full max-w-5xl items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:gap-16'
			: 'contents'}
	>
		{#if data.teaser}
			<FeatureTeaserCard teaser={data.teaser} />
		{/if}

		<div class="w-full max-w-md space-y-8">
			<div>
				<h2 class="mt-6 text-center text-3xl font-extrabold text-[var(--dash-text)]">
					Join Smart Job Seeker
				</h2>
				{#if data.teaser}
					<p class="mt-2 text-center text-sm text-[var(--dash-text-secondary)]">
						Create your account to start using {data.teaser.title}.
					</p>
				{/if}
				<p class="mt-2 text-center text-sm text-[var(--dash-text-secondary)]">
					Already have an account?
					<a
						href="{resolve('login')}{wantedQuery ? `?${wantedQuery}` : ''}"
						class="font-medium text-[var(--dash-primary)] hover:text-[var(--dash-primary-hover)]"
					>
						Sign in
					</a>
				</p>
			</div>

			<form method="POST" class="mt-8 space-y-6" onsubmit={handleSubmit}>
				{#if error}
					<div class="rounded-md bg-[var(--dash-error-light)] p-4">
						<p class="text-sm text-[var(--dash-error)]">{error}</p>
					</div>
				{/if}

				<div class="space-y-4">
					<div>
						<label for="name" class="block text-sm font-medium text-[var(--dash-text)]">Name</label>
						<input
							id="name"
							name="name"
							type="text"
							autocomplete="name"
							bind:value={name}
							required
							class="mt-1 block w-full rounded-md border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] focus:border-[var(--dash-primary)] focus:ring-[var(--dash-primary)] focus:outline-none sm:text-sm"
							placeholder="Your name"
						/>
					</div>
					<div>
						<label for="email" class="block text-sm font-medium text-[var(--dash-text)]">
							Email
						</label>
						<input
							id="email"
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
						<label for="password" class="block text-sm font-medium text-[var(--dash-text)]">
							Password
						</label>
						<input
							id="password"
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
						<label for="confirm-password" class="block text-sm font-medium text-[var(--dash-text)]">
							Confirm password
						</label>
						<input
							id="confirm-password"
							name="confirm-password"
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

				{#if data.turnstileEnabled}
					<div class="flex justify-center" bind:this={turnstileContainer}></div>
				{/if}

				<div>
					<button
						type="submit"
						disabled={loading ||
							(mustAccept && !acceptedTerms) ||
							(data.turnstileEnabled && !turnstileToken)}
						class="flex w-full justify-center rounded-md border border-transparent bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--dash-primary-hover)] focus:ring-2 focus:ring-[var(--dash-primary)] focus:ring-offset-2 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
					>
						{#if loading}
							<Spinner size="w-4 h-4" class="mr-2" />
							Creating account...
						{:else}
							Join
						{/if}
					</button>
				</div>
			</form>

			<p class="text-center text-xs text-[var(--dash-text-muted)]">
				<a class="underline" href={resolve('privacy')}>Privacy</a>
				&middot;
				<a class="underline" href={resolve('terms')}>Terms</a>
			</p>
		</div>
	</div>
</div>
