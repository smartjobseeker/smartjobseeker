<script lang="ts">
	/**
	 * Two-step sign-in, for the account's own owner to turn on and off.
	 *
	 * Turning it on is three moves, each checked by the server: the password
	 * (which returns a secret and ten backup codes), then a code from the app
	 * that now holds the secret, and only that second answer switches it on.
	 * A secret that was asked for and never confirmed protects nothing and
	 * asks for nothing at sign-in.
	 *
	 * The backup codes are in the first answer and are shown after the second,
	 * once. They cannot be read back later, only replaced.
	 */
	import { invalidateAll } from '$app/navigation';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faShieldHalved } from '@fortawesome/free-solid-svg-icons';
	import { authClient } from '#lib/auth-client.ts';
	import QrCode from '#lib/components/QrCode.svelte';
	import Spinner from '#lib/components/Spinner.svelte';

	interface Props {
		/** Two-step sign-in is on for this account. */
		enabled: boolean;
		/** An admin has this account open as its user: the card would act on the admin's own. */
		viewedByAdmin: boolean;
		/** The account has an admin or staff flag, which counts only with this on. */
		holdsRights: boolean;
		/** That flag is held back right now, for want of this. */
		rightsWithheld: boolean;
	}

	let { enabled, viewedByAdmin, holdsRights, rightsWithheld }: Props = $props();

	type Mode = 'idle' | 'start' | 'confirm' | 'codes' | 'newCodes' | 'turnOff';
	let mode = $state<Mode>('idle');

	let password = $state('');
	let code = $state('');
	let busy = $state(false);
	let error = $state('');

	/** What the app reads: `otpauth://totp/…?secret=…`. Held only while setting up. */
	let setupUri = $state('');
	let backupCodes = $state<string[]>([]);
	let copied = $state(false);

	/** The secret out of the address, in groups of four, for typing it in by hand. */
	let setupKey = $derived.by(() => {
		if (!setupUri) return '';
		try {
			const secret = new URL(setupUri).searchParams.get('secret') ?? '';
			return secret.replace(/(.{4})/g, '$1 ').trim();
		} catch {
			return '';
		}
	});

	const ERRORS: Record<string, string> = {
		INVALID_PASSWORD: 'That is not your password.',
		INVALID_CODE:
			'That code is not right. Codes change every 30 seconds: enter the one showing now.',
		TOTP_ALREADY_ENABLED: 'Two-step sign-in is already on for this account.'
	};

	function say(err: { code?: string; message?: string; status?: number } | null): string {
		if (!err) return '';
		if (err.status === 429) return 'Too many tries in a row. Wait a few seconds and try again.';
		return ERRORS[err.code ?? ''] ?? err.message ?? 'That did not work. Try again.';
	}

	function reset(to: Mode = 'idle') {
		mode = to;
		password = '';
		code = '';
		error = '';
		copied = false;
	}

	async function run(action: () => Promise<void>) {
		busy = true;
		error = '';
		try {
			await action();
		} catch {
			error = 'Network error, please try again.';
		} finally {
			busy = false;
		}
	}

	/** Step 1: the password, for a secret and the backup codes. */
	const start = () =>
		run(async () => {
			const result = await authClient.twoFactor.enable({ password });
			if (result.error) {
				error = say(result.error);
				return;
			}
			const answer = result.data as { totpURI?: string; backupCodes?: string[] };
			setupUri = answer.totpURI ?? '';
			backupCodes = answer.backupCodes ?? [];
			reset('confirm');
		});

	/** Step 2: a code from the app proves it holds the secret, and switches this on. */
	const confirm = () =>
		run(async () => {
			const result = await authClient.twoFactor.verifyTotp({ code: code.replace(/\s+/g, '') });
			if (result.error) {
				error = say(result.error);
				code = '';
				return;
			}
			setupUri = '';
			reset('codes');
			// The session was replaced and the account's rights may be back: the
			// layout's admin menu and the notice above come from the server.
			await invalidateAll();
		});

	const newCodes = () =>
		run(async () => {
			const result = await authClient.twoFactor.generateBackupCodes({ password });
			if (result.error) {
				error = say(result.error);
				return;
			}
			backupCodes = (result.data as { backupCodes?: string[] }).backupCodes ?? [];
			reset('codes');
		});

	const turnOff = () =>
		run(async () => {
			const result = await authClient.twoFactor.disable({ password });
			if (result.error) {
				error = say(result.error);
				return;
			}
			backupCodes = [];
			reset();
			await invalidateAll();
		});

	async function copyCodes() {
		try {
			await navigator.clipboard.writeText(backupCodes.join('\n'));
			copied = true;
		} catch {
			// No clipboard here (an insecure origin, a refused permission): the
			// codes are on the screen to be written down.
		}
	}

	function doneWithCodes() {
		backupCodes = [];
		reset();
	}

	const inputClass =
		'w-full max-w-sm rounded-md border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 text-sm text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:outline-none';
	const primaryClass =
		'flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50';
	const quietClass =
		'px-4 py-2 text-sm font-medium text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]';
</script>

{#snippet passwordStep(label: string, action: () => void, danger = false)}
	<form
		class="space-y-4"
		onsubmit={(e) => {
			e.preventDefault();
			action();
		}}
	>
		<div>
			<label
				for="two-step-password"
				class="mb-1.5 block text-sm font-medium text-[var(--dash-text)]"
			>
				Your password
			</label>
			<input
				type="password"
				id="two-step-password"
				bind:value={password}
				autocomplete="current-password"
				class={inputClass}
				style="--tw-ring-color: var(--dash-primary);"
			/>
		</div>
		{#if error}
			<p class="text-sm" style="color: var(--dash-error);">{error}</p>
		{/if}
		<div class="flex items-center gap-3">
			<button
				type="submit"
				disabled={busy || !password}
				class={danger
					? 'flex items-center gap-2 rounded-lg border border-[var(--dash-error)] px-4 py-2 text-sm font-medium text-[var(--dash-error)] transition-colors hover:bg-[var(--dash-error-light)] disabled:cursor-not-allowed disabled:opacity-50'
					: primaryClass}
			>
				{#if busy}<Spinner size="w-4 h-4" />{/if}
				{label}
			</button>
			<button type="button" onclick={() => reset()} class={quietClass}>Cancel</button>
		</div>
	</form>
{/snippet}

<div class="space-y-4">
	<div class="flex items-start gap-3">
		<FontAwesomeIcon
			icon={faShieldHalved}
			class="mt-0.5 h-5 w-5 flex-shrink-0 text-[var(--dash-text-muted)]"
		/>
		<div class="space-y-1">
			<p class="text-sm font-medium text-[var(--dash-text)]">
				Two-step sign-in (2FA)
				{#if enabled}
					<span
						class="ml-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
						style="background: var(--dash-success-light); color: var(--dash-success);"
					>
						<FontAwesomeIcon icon={faCheck} class="h-3 w-3" />
						On
					</span>
				{/if}
			</p>
			<p class="max-w-2xl text-sm text-[var(--dash-text)]">
				{#if enabled}
					After your password, you also enter a code from your authenticator app, which changes
					every 30 seconds. So nobody can sign in with your password alone.
				{:else}
					Protect your account with an extra check when you sign in: a code from an authenticator
					app on your phone, like Google Authenticator or Aegis.
				{/if}
			</p>
		</div>
	</div>

	{#if rightsWithheld}
		<div
			class="rounded-md border border-[var(--dash-warning-border)] bg-[var(--dash-warning-light)] p-3"
		>
			<p class="text-sm text-[var(--dash-text)]">
				<strong>Your admin and staff rights are off until you turn this on.</strong> An admin can open
				every account, so those rights count only on an account that signs in with two steps. They are
				back the moment it is on.
			</p>
		</div>
	{/if}

	{#if viewedByAdmin}
		<p class="text-sm text-[var(--dash-text-muted)]">
			Not available while this account is open as its user: it can only be changed by the person
			signed in to it.
		</p>
	{:else if mode === 'idle'}
		{#if enabled}
			<div class="flex flex-wrap items-center gap-3">
				<button
					type="button"
					onclick={() => reset('newCodes')}
					class="rounded-lg border border-[var(--dash-border-input)] px-4 py-2 text-sm font-medium text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg-hover)]"
				>
					New backup codes
				</button>
				<button type="button" onclick={() => reset('turnOff')} class={quietClass}>Turn off</button>
			</div>
		{:else}
			<button type="button" onclick={() => reset('start')} class={primaryClass}>Turn on</button>
		{/if}
	{:else if mode === 'start'}
		{@render passwordStep('Continue', start)}
	{:else if mode === 'confirm'}
		<form
			class="space-y-4"
			onsubmit={(e) => {
				e.preventDefault();
				confirm();
			}}
		>
			<div class="space-y-2">
				<p class="text-sm font-medium text-[var(--dash-text)]">
					1. Scan this with your authenticator app
				</p>
				<p class="max-w-2xl text-sm text-[var(--dash-text-muted)]">
					Any app that shows six-digit sign-in codes works: Aegis, Google Authenticator, a password
					manager. In the app, choose to add an account and point the camera at the code.
				</p>
				<QrCode text={setupUri} label="The code your authenticator app scans" />
				{#if setupKey}
					<p class="text-sm text-[var(--dash-text-muted)]">
						Or type this key into the app by hand:
						<span class="font-mono text-[var(--dash-text)] select-all">{setupKey}</span>
					</p>
				{/if}
			</div>

			<div>
				<label for="two-step-code" class="mb-1.5 block text-sm font-medium text-[var(--dash-text)]">
					2. Enter the code the app now shows
				</label>
				<input
					type="text"
					id="two-step-code"
					inputmode="numeric"
					autocomplete="one-time-code"
					bind:value={code}
					placeholder="000000"
					class="{inputClass} max-w-[10rem] text-center font-mono tracking-widest"
					style="--tw-ring-color: var(--dash-primary);"
				/>
			</div>
			<p class="text-sm text-[var(--dash-text-muted)]">
				Turning this on signs you out everywhere else.
			</p>
			{#if error}
				<p class="text-sm" style="color: var(--dash-error);">{error}</p>
			{/if}
			<div class="flex items-center gap-3">
				<button type="submit" disabled={busy || !code.trim()} class={primaryClass}>
					{#if busy}<Spinner size="w-4 h-4" />{/if}
					Turn on
				</button>
				<button
					type="button"
					onclick={() => {
						setupUri = '';
						backupCodes = [];
						reset();
					}}
					class={quietClass}
				>
					Cancel
				</button>
			</div>
		</form>
	{:else if mode === 'codes'}
		<div class="space-y-3">
			<p class="text-sm text-[var(--dash-text)]">
				<strong>Save these backup codes now.</strong> Each one signs you in once when your phone is not
				at hand. They are shown only this time; you can replace them here later, not read them back.
			</p>
			<ul
				class="grid max-w-sm grid-cols-2 gap-x-6 gap-y-1 rounded-md border border-[var(--dash-border)] bg-[var(--dash-bg)] p-3 font-mono text-sm text-[var(--dash-text)]"
			>
				{#each backupCodes as backupCode (backupCode)}
					<li class="select-all">{backupCode}</li>
				{/each}
			</ul>
			<div class="flex items-center gap-3">
				<button type="button" onclick={doneWithCodes} class={primaryClass}>
					I have saved them
				</button>
				<button type="button" onclick={copyCodes} class={quietClass}>
					{copied ? 'Copied' : 'Copy'}
				</button>
			</div>
		</div>
	{:else if mode === 'newCodes'}
		<p class="max-w-2xl text-sm text-[var(--dash-text-muted)]">
			New codes replace the ten you have: the old ones stop working.
		</p>
		{@render passwordStep('Make new codes', newCodes)}
	{:else if mode === 'turnOff'}
		<p class="max-w-2xl text-sm text-[var(--dash-text-muted)]">
			Signing in will ask for your password alone again.
			{#if holdsRights}
				<strong class="text-[var(--dash-text)]">
					Your admin and staff rights go off with it, until you turn it on again.
				</strong>
			{/if}
		</p>
		{@render passwordStep('Turn off', turnOff, true)}
	{/if}
</div>
