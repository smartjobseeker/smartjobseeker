<script lang="ts">
	import { authClient } from '#lib/auth-client.ts';
	import { CONFIRM_HEADER, NOT_CONFIRMED, sendNewConfirmLink } from '#lib/confirm-address.ts';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { untrack } from 'svelte';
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
	const offerSignup = $derived(data.registrationOpen && !data.confirm && !data.confirmFailed);

	// Filled in once: the link in the mail is a page load of its own.
	let email = $state(untrack(() => data.confirm?.email ?? ''));
	let password = $state('');
	let error = $state('');
	// A new confirmation link is on its way: news, not an error.
	let linkSent = $state('');
	let loading = $state(false);

	// Two-step sign-in. The password was right and the account asks for a
	// second step: the server answers `twoFactorRedirect` and keeps the sign-in
	// open for ten minutes, waiting for a code from the authenticator app or
	// one of the backup codes.
	let step = $state<'password' | 'code'>('password');
	let code = $state('');
	let useBackupCode = $state(false);

	/** What the server says about a code, in words, and whether it ends the sign-in. */
	const CODE_ERRORS: Record<string, { message: string; startOver?: boolean }> = {
		INVALID_CODE: {
			message: 'That code is not right. Codes change every 30 seconds: enter the one showing now.'
		},
		INVALID_BACKUP_CODE: { message: 'That is not one of your unused backup codes.' },
		TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: {
			message: 'Too many wrong codes. Sign in again to try once more.',
			startOver: true
		},
		ACCOUNT_TEMPORARILY_LOCKED: {
			message: 'Too many wrong codes. Signing in to this account is locked for 15 minutes.',
			startOver: true
		},
		INVALID_TWO_FACTOR_COOKIE: {
			message: 'That took longer than ten minutes. Sign in again.',
			startOver: true
		}
	};

	function startOver() {
		step = 'password';
		password = '';
		code = '';
		useBackupCode = false;
	}

	function signedIn() {
		track('login_succeeded');

		// Redirect to the intended page or dashboard
		// The fallback is resolved; `redirectTo` is the ?redirect= param the login
		// page was reached with, so it is a runtime string and not a route id.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(data.redirectTo || resolve('home'));
	}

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
		linkSent = '';
		loading = true;

		try {
			const result = await authClient.signIn.email(
				{ email, password },
				data.confirm ? { headers: { [CONFIRM_HEADER]: data.confirm.token } } : {}
			);

			// The password was right, so this is the account's owner, and the link
			// from signing up has probably run out.
			if (result.error?.code === NOT_CONFIRMED) {
				const link = await sendNewConfirmLink(
					(request) => authClient.sendVerificationEmail(request),
					email,
					data.wanted
				);
				if (link.sent) linkSent = link.message;
				else error = link.message;
				return;
			}

			if (result.error) {
				error = result.error.message || 'Login failed';
				return;
			}

			// Not signed in yet: the account has two-step sign-in on.
			if ((result.data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
				step = 'code';
				code = '';
				return;
			}

			signedIn();
		} catch (err) {
			error = err instanceof Error ? err.message : 'An error occurred';
		} finally {
			loading = false;
		}
	}

	async function handleCode(e: Event) {
		e.preventDefault();
		error = '';
		loading = true;

		try {
			// Typed with the spaces an app shows it in, or without the dash a
			// backup code is printed with: both are the same code.
			const entered = code.replace(/\s+/g, '');
			const result = useBackupCode
				? await authClient.twoFactor.verifyBackupCode({
						code: /^[A-Za-z0-9]{10}$/.test(entered)
							? `${entered.slice(0, 5)}-${entered.slice(5)}`
							: entered
					})
				: await authClient.twoFactor.verifyTotp({ code: entered });

			if (result.error) {
				const known = CODE_ERRORS[result.error.code ?? ''];
				error = known?.message ?? result.error.message ?? 'That did not work. Try again.';
				if (known?.startOver) startOver();
				else code = '';
				return;
			}

			signedIn();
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
	class="flex min-h-dvh items-start justify-center bg-[var(--dash-bg)] px-4 pt-16 pb-12 transition-colors sm:items-center sm:px-6 sm:py-12 lg:px-8"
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
					class="text-center text-2xl font-extrabold text-[var(--dash-text)] sm:text-3xl {data.teaser
						? 'lg:text-left lg:text-2xl'
						: 'sm:mt-6'}"
				>
					{#if step === 'code'}
						Enter your code
					{:else if data.confirm}
						Confirm your email address
					{:else if data.teaser}
						{data.confirmFailed ? 'Sign in to continue' : 'Already have an account?'}
					{:else}
						Sign in to your account
					{/if}
				</h2>
				{#if step === 'code'}
					<p
						class="mt-2 text-center text-sm text-[var(--dash-text-secondary)] {data.teaser
							? 'lg:text-left'
							: ''}"
					>
						{#if useBackupCode}
							Enter one of the backup codes you saved when you turned two-step sign-in on. Each
							works once.
						{:else}
							This account has two-step sign-in on. Open your authenticator app and enter the
							six-digit code it shows for Smart Job Seeker.
						{/if}
					</p>
				{:else if data.confirm}
					<p
						class="mt-2 text-center text-sm text-[var(--dash-text-secondary)] {data.teaser
							? 'lg:text-left'
							: ''}"
					>
						Sign in with the password you chose, and your address is confirmed. If it isn't
						accepted, reset it below and then sign in.
					</p>
				{:else if data.teaser}
					<p class="mt-2 text-center text-sm text-[var(--dash-text-secondary)] lg:text-left">
						Sign in and you'll go straight to {data.teaser.title}.
					</p>
				{/if}
			</div>

			{#if linkSent}
				<div class="rounded-md bg-[var(--dash-success-light)] p-4" role="status">
					<p class="text-sm text-[var(--dash-success)]">{linkSent}</p>
				</div>
			{:else if data.confirmFailed}
				<div class="rounded-md bg-[var(--dash-error-light)] p-4">
					<p class="text-sm text-[var(--dash-error)]">
						That confirmation link has expired or was already used. Sign in, and if your address
						still needs confirming we'll send you a new one.
					</p>
				</div>
			{:else if data.invited}
				<div class="rounded-md bg-[var(--dash-success-light)] p-4" role="status">
					<p class="text-sm text-[var(--dash-success)]">
						Your account is set up. Sign in with the password you just chose. If we ask you to
						confirm your email address first, the link is in your inbox.
					</p>
				</div>
			{:else if data.deleted}
				<div class="rounded-md bg-[var(--dash-success-light)] p-4" role="status">
					<p class="text-sm text-[var(--dash-success)]">
						Your account is being deleted and you are signed out. It is erased for good after {data.graceDays}
						days. Until then it can still be restored{#if data.supportEmail}: write to
							<a class="underline" href="mailto:{data.supportEmail}">{data.supportEmail}</a>{/if}.
					</p>
				</div>
			{/if}
			{#if step === 'code'}
				<form class="mt-8 space-y-6" onsubmit={handleCode}>
					{#if error}
						<div class="rounded-md bg-red-50 p-4">
							<p class="text-sm text-red-700">{error}</p>
						</div>
					{/if}

					<div>
						<label for="sign-in-code" class="sr-only">
							{useBackupCode ? 'Backup code' : 'Code from your authenticator app'}
						</label>
						<!-- The one field of a step the person has just been moved to. -->
						<!-- svelte-ignore a11y_autofocus -->
						<input
							id="sign-in-code"
							type="text"
							inputmode={useBackupCode ? 'text' : 'numeric'}
							autocomplete="one-time-code"
							autocapitalize="off"
							spellcheck="false"
							autofocus
							bind:value={code}
							required
							class="relative block w-full appearance-none rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-center font-mono text-lg tracking-widest text-[var(--dash-text)] placeholder-[var(--dash-text-muted)] transition-colors focus:z-10 focus:border-[var(--dash-primary)] focus:ring-[var(--dash-primary)] focus:outline-none"
							placeholder={useBackupCode ? 'xxxxx-xxxxx' : '000000'}
						/>
					</div>

					<div>
						<button
							type="submit"
							disabled={loading || !code.trim()}
							class="group relative flex w-full justify-center rounded-md border border-transparent bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--dash-primary-hover)] focus:ring-2 focus:ring-[var(--dash-primary)] focus:ring-offset-2 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
						>
							{#if loading}
								<Spinner size="w-4 h-4" class="mr-2" />
								Checking...
							{:else}
								Sign in
							{/if}
						</button>
					</div>

					<div class="flex items-center justify-between text-sm">
						<button
							type="button"
							onclick={() => {
								useBackupCode = !useBackupCode;
								code = '';
								error = '';
							}}
							class="font-medium text-[var(--dash-primary)] hover:opacity-80"
						>
							{useBackupCode ? 'Use the app instead' : 'Use a backup code'}
						</button>
						<button
							type="button"
							onclick={() => {
								error = '';
								startOver();
							}}
							class="text-[var(--dash-text-muted)] hover:text-[var(--dash-text)]"
						>
							Start over
						</button>
					</div>

					<p class="text-center text-xs text-[var(--dash-text-muted)]">
						No app and no backup codes left?
						{#if data.supportEmail}
							Write to <a class="underline" href="mailto:{data.supportEmail}">
								{data.supportEmail}
							</a> from your account's address and we will help you back in.
						{:else}
							Ask whoever runs this site to reset two-step sign-in for your account.
						{/if}
					</p>
				</form>
			{:else}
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

					<!-- The button follows the fields directly: with a phone's keyboard
					     open there is room for little more than the fields and it. -->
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
								{data.confirm ? 'Confirm and sign in' : 'Sign in'}
							{/if}
						</button>
					</div>

					<div class="text-center text-sm">
						<a
							href={resolve('forgot-password')}
							class="font-medium text-[var(--dash-primary)] hover:opacity-80"
						>
							Forgot your password?
						</a>
					</div>
				</form>
			{/if}

			<p class="text-center text-sm text-[var(--dash-text-muted)]">
				{#if step === 'code'}
					<!-- Nothing to offer here: the person is halfway through signing in. -->
				{:else if offerSignup}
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
