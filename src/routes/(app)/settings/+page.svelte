<script lang="ts">
	import { untrack } from 'svelte';
	import type { PageData } from './$types';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheck,
		faCog,
		faEye,
		faEyeSlash,
		faFileContract,
		faPencil
	} from '@fortawesome/free-solid-svg-icons';
	import { resolve } from '$app/paths';
	import { authClient } from '#lib/auth-client.ts';
	import Card from '../components/Card.svelte';
	import TwoStepSignIn from './TwoStepSignIn.svelte';
	import ConfirmModal from '../profile/components/ConfirmModal.svelte';
	import SectionHeader from '../profile/components/SectionHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { autoSaveField, diffPayload, recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import { formatTzLabel, TIMEZONE_OPTIONS, unlistedTimezone } from '#lib/timezone.ts';
	import { defaultTimeFormat, formatDate, isHour12, resolveTimeFormat } from '#lib/format-date.ts';

	let { data }: { data: PageData } = $props();

	// The consent to sensitive details: ticking or unticking it asks first.
	const consentGiven = $derived(!!data.specialCategories?.givenAt);
	let confirmingConsent = $state(false);
	let consentError = $state('');
	let consentForm = $state<HTMLFormElement>();

	// Email
	let email = $state(page.data.user.email);
	let emailSaving = $state(false);
	let emailSaved = $state(false);
	let emailError = $state('');
	let emailOpen = $state(false);
	// Asked for on the server too: whoever changes the address has the account.
	let emailPassword = $state('');

	const originalEmail = page.data.user.email;
	const emailChanged = $derived(email !== originalEmail);

	// Password
	let currentPassword = $state('');
	let newPassword = $state('');
	let confirmPassword = $state('');
	let pwSaving = $state(false);
	let pwSaved = $state(false);
	let pwError = $state('');
	let pwOpen = $state(false);
	let showCurrentPassword = $state(false);
	let showNewPassword = $state(false);

	const MIN_PASSWORD_LENGTH = 8;
	const pwValid = $derived(
		currentPassword.length > 0 &&
			newPassword.length >= MIN_PASSWORD_LENGTH &&
			newPassword === confirmPassword
	);
	const pwMismatch = $derived(confirmPassword.length > 0 && newPassword !== confirmPassword);

	// Timezone + time format — auto-saved as one PATCH with an undo window.
	// (Email and password below stay on explicit save: both need the current
	// credential and a verification round-trip, so "undo" means nothing there.)
	type DisplaySettings = { timezone: string; timeFormat: string | null };
	// Starts from the server's once, at mount; the field saves itself from then on.
	const loadedDisplay = untrack(() => ({
		timezone: data.timezone || '',
		timeFormat: data.timeFormatRaw
	}));
	let timezone = $state(loadedDisplay.timezone);
	// Time format: null = auto, "12h", "24h"
	let timeFormat = $state<string | null>(loadedDisplay.timeFormat);

	const displayField = autoSaveField<DisplaySettings>({
		armOnInteraction: true,
		initial: { ...loadedDisplay },
		save: async (v, prev) => {
			const changed = diffPayload(
				{ timezone: v.timezone, time_format: v.timeFormat },
				{ timezone: prev.timezone, time_format: prev.timeFormat }
			);
			if (Object.keys(changed).length === 0) return;

			const res = await fetch('/api/account', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(changed)
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				throw new Error(body.message || `Save failed (${res.status})`);
			}
		},
		onSaved: (v) => {
			timezone = v.timezone;
			timeFormat = v.timeFormat;
		},
		equal: recordsEqual
	});
	$effect(() => {
		// Never persist an empty timezone — the select starts blank on accounts
		// that have never set one, and the auto-detect below fills it in.
		if (!timezone) return;
		displayField.set({ timezone, timeFormat });
	});

	// Resolved format for display (never null)
	const resolvedFormat = $derived(resolveTimeFormat(timeFormat, timezone));

	const autoLabel = $derived(
		`Auto (${defaultTimeFormat(timezone) === '12h' ? '12-hour' : '24-hour'})`
	);

	// Live clock for selected timezone
	let currentTime = $state('');

	$effect(() => {
		if (!timezone) {
			currentTime = '';
			return;
		}
		const fmt = resolvedFormat;
		function updateTime() {
			try {
				currentTime = new Intl.DateTimeFormat('en-US', {
					timeZone: timezone,
					hour: 'numeric',
					minute: '2-digit',
					second: '2-digit',
					weekday: 'short',
					hour12: isHour12(fmt)
				}).format(new Date());
			} catch {
				currentTime = '';
			}
		}
		updateTime();
		const interval = setInterval(updateTime, 1000);
		return () => clearInterval(interval);
	});

	// Auto-detect timezone from browser if none is saved
	$effect(() => {
		if (!timezone) {
			try {
				const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
				if (detected) timezone = detected;
			} catch {
				// ignore
			}
		}
	});

	async function saveEmail() {
		if (!emailChanged || !email.trim() || !emailPassword) return;

		emailSaving = true;
		emailError = '';
		emailSaved = false;

		try {
			// A field of ours beside better-auth's own (auth/signup-gate.ts).
			const change = {
				newEmail: email.trim(),
				callbackURL: '/settings',
				currentPassword: emailPassword
			};
			const result = await authClient.changeEmail(change);

			if (result.error) {
				emailError = result.error.message || 'Failed to update email';
				return;
			}

			emailSaved = true;
			emailPassword = '';
			setTimeout(() => (emailSaved = false), 5000);
		} catch {
			emailError = 'Network error, please try again';
		} finally {
			emailSaving = false;
		}
	}

	async function changePassword() {
		if (!pwValid) return;

		pwSaving = true;
		pwError = '';
		pwSaved = false;

		try {
			const result = await authClient.changePassword({
				currentPassword,
				newPassword,
				// Signs every other device out; the server does so whatever is sent.
				revokeOtherSessions: true
			});

			if (result.error) {
				pwError = result.error.message || 'Failed to change password';
				return;
			}

			pwSaved = true;
			currentPassword = '';
			newPassword = '';
			confirmPassword = '';
			setTimeout(() => (pwSaved = false), 5000);
		} catch {
			pwError = 'Network error, please try again';
		} finally {
			pwSaving = false;
		}
	}
</script>

<svelte:head>
	<title>Account Settings - Smart Job Seeker</title>
</svelte:head>

<SectionHeader title="Account Settings" icon={faCog} />

<div class="space-y-6" use:armOn={displayField.arm}>
	<Card padding="lg">
		<div class="space-y-5">
			<!-- Email row -->
			{#if !emailOpen}
				<div class="flex items-center gap-3">
					<p class="w-20 shrink-0 text-sm font-medium text-[var(--dash-text)]">Email</p>
					<p class="text-sm text-[var(--dash-text-muted)]">{originalEmail}</p>
					<button
						type="button"
						onclick={() => (emailOpen = true)}
						class="text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
						title="Change email"
					>
						<FontAwesomeIcon icon={faPencil} class="h-3 w-3" />
					</button>
				</div>
			{:else}
				<div class="space-y-4">
					<div>
						<label
							for="account-email"
							class="mb-1.5 block text-sm font-medium text-[var(--dash-text)]"
						>
							Email address
						</label>
						<input
							type="email"
							id="account-email"
							bind:value={email}
							class="w-full max-w-sm rounded-md border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 text-sm text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:outline-none"
							style="--tw-ring-color: var(--dash-primary);"
							placeholder="your@email.com"
						/>
						<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
							A verification email will be sent to confirm any changes.
						</p>
					</div>

					<div>
						<label
							for="email-password"
							class="mb-1.5 block text-sm font-medium text-[var(--dash-text)]"
						>
							Current password
						</label>
						<input
							type="password"
							id="email-password"
							bind:value={emailPassword}
							autocomplete="current-password"
							class="w-full max-w-sm rounded-md border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 text-sm text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:outline-none"
							style="--tw-ring-color: var(--dash-primary);"
						/>
					</div>

					{#if emailError}
						<p class="text-sm" style="color: var(--dash-error);">{emailError}</p>
					{/if}

					{#if emailSaved}
						<p class="text-sm" style="color: var(--dash-success);">
							Verification email sent to <strong>{email}</strong>. Please check your inbox to
							confirm the change.
						</p>
					{/if}

					<div class="flex items-center gap-3">
						<button
							type="button"
							onclick={saveEmail}
							disabled={emailSaving || !emailChanged || !email.trim() || !emailPassword}
							class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
						>
							{#if emailSaving}
								<Spinner size="w-4 h-4" />
								Saving...
							{:else if emailSaved}
								<FontAwesomeIcon icon={faCheck} class="h-4 w-4" />
								Saved
							{:else}
								Save
							{/if}
						</button>
						<button
							type="button"
							onclick={() => {
								emailOpen = false;
								email = originalEmail;
								emailPassword = '';
								emailError = '';
							}}
							class="px-4 py-2 text-sm font-medium text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
						>
							Cancel
						</button>
					</div>
				</div>
			{/if}

			<hr class="border-[var(--dash-border)]" />

			<!-- Password row -->
			{#if !pwOpen}
				<div class="flex items-center gap-3">
					<p class="w-20 shrink-0 text-sm font-medium text-[var(--dash-text)]">Password</p>
					<p class="text-sm tracking-wider text-[var(--dash-text-muted)]">••••••••••••</p>
					<button
						type="button"
						onclick={() => (pwOpen = true)}
						class="text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
						title="Change password"
					>
						<FontAwesomeIcon icon={faPencil} class="h-3 w-3" />
					</button>
				</div>
			{:else}
				<div class="space-y-4">
					<div>
						<label
							for="current-password"
							class="mb-1.5 block text-sm font-medium text-[var(--dash-text)]"
						>
							Current password
						</label>
						<div class="relative w-full max-w-sm">
							<input
								type={showCurrentPassword ? 'text' : 'password'}
								id="current-password"
								bind:value={currentPassword}
								autocomplete="current-password"
								class="w-full rounded-md border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 pr-10 text-sm text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:outline-none"
								style="--tw-ring-color: var(--dash-primary);"
							/>
							<button
								type="button"
								onclick={() => (showCurrentPassword = !showCurrentPassword)}
								class="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--dash-text-muted)] hover:text-[var(--dash-text)]"
								tabindex={-1}
							>
								<FontAwesomeIcon icon={showCurrentPassword ? faEyeSlash : faEye} class="h-4 w-4" />
							</button>
						</div>
					</div>

					<div>
						<label
							for="new-password"
							class="mb-1.5 block text-sm font-medium text-[var(--dash-text)]"
						>
							New password
						</label>
						<div class="relative w-full max-w-sm">
							<input
								type={showNewPassword ? 'text' : 'password'}
								id="new-password"
								bind:value={newPassword}
								autocomplete="new-password"
								class="w-full rounded-md border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 pr-10 text-sm text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:outline-none"
								style="--tw-ring-color: var(--dash-primary);"
							/>
							<button
								type="button"
								onclick={() => (showNewPassword = !showNewPassword)}
								class="absolute top-1/2 right-2.5 -translate-y-1/2 text-[var(--dash-text-muted)] hover:text-[var(--dash-text)]"
								tabindex={-1}
							>
								<FontAwesomeIcon icon={showNewPassword ? faEyeSlash : faEye} class="h-4 w-4" />
							</button>
						</div>
						{#if newPassword.length > 0 && newPassword.length < MIN_PASSWORD_LENGTH}
							<p class="mt-1 text-xs" style="color: var(--dash-error);">
								Password must be at least {MIN_PASSWORD_LENGTH} characters
							</p>
						{/if}
					</div>

					<div>
						<label
							for="confirm-password"
							class="mb-1.5 block text-sm font-medium text-[var(--dash-text)]"
						>
							Confirm new password
						</label>
						<input
							type="password"
							id="confirm-password"
							bind:value={confirmPassword}
							autocomplete="new-password"
							class="w-full max-w-sm rounded-md border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 text-sm text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:outline-none"
							style="--tw-ring-color: var(--dash-primary);"
						/>
						{#if pwMismatch}
							<p class="mt-1 text-xs" style="color: var(--dash-error);">Passwords don't match</p>
						{/if}
					</div>

					{#if pwError}
						<p class="text-sm" style="color: var(--dash-error);">{pwError}</p>
					{/if}

					{#if pwSaved}
						<p class="text-sm" style="color: var(--dash-success);">
							Password updated successfully.
						</p>
					{/if}

					<div class="flex items-center gap-3">
						<button
							type="button"
							onclick={changePassword}
							disabled={pwSaving || !pwValid}
							class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
						>
							{#if pwSaving}
								<Spinner size="w-4 h-4" />
								Updating...
							{:else if pwSaved}
								<FontAwesomeIcon icon={faCheck} class="h-4 w-4" />
								Updated
							{:else}
								Update password
							{/if}
						</button>
						<button
							type="button"
							onclick={() => {
								pwOpen = false;
								currentPassword = '';
								newPassword = '';
								confirmPassword = '';
								pwError = '';
							}}
							class="px-4 py-2 text-sm font-medium text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
						>
							Cancel
						</button>
					</div>
				</div>
			{/if}
		</div>
	</Card>

	<!-- The id is where the admin gate sends an admin whose rights are held
	     back for want of this (auth/second-factor.ts). -->
	{#if data.secondFactor}
		<div id="two-step">
			<Card padding="lg">
				<TwoStepSignIn {...data.secondFactor} />
			</Card>
		</div>
	{/if}

	<div id="timezone">
		<Card padding="lg">
			<div class="space-y-5">
				<div>
					<label
						for="account-timezone"
						class="mb-1.5 block text-sm font-medium text-[var(--dash-text)]"
					>
						Timezone
					</label>
					<select
						id="account-timezone"
						bind:value={timezone}
						class="w-full max-w-xs rounded-md border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 text-sm text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:outline-none"
						style="--tw-ring-color: var(--dash-primary);"
					>
						<option value="">Select timezone...</option>
						{#if unlistedTimezone(timezone)}
							<option value={timezone}>{formatTzLabel(timezone)}</option>
						{/if}
						{#each TIMEZONE_OPTIONS as group (group.group)}
							<optgroup label={group.group}>
								{#each group.zones as tz (tz)}
									<option value={tz}>{formatTzLabel(tz)}</option>
								{/each}
							</optgroup>
						{/each}
					</select>
					{#if currentTime}
						<p class="mt-2 text-sm text-[var(--dash-text)]">
							Current time: <span class="font-medium">{currentTime}</span>
						</p>
					{/if}
					<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
						Used to time your matches by email. Applies to all your profiles.
					</p>
				</div>

				<div>
					<p
						id="time-format-label"
						class="mb-1.5 block text-sm font-medium text-[var(--dash-text)]"
					>
						Time format
					</p>
					<div
						role="group"
						aria-labelledby="time-format-label"
						class="inline-flex overflow-hidden rounded-lg border border-[var(--dash-border-input)]"
					>
						<button
							type="button"
							onclick={() => (timeFormat = null)}
							class="px-3 py-1.5 text-sm transition-colors {timeFormat === null
								? 'bg-[var(--dash-primary)] text-white'
								: 'bg-[var(--dash-card)] text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)]'}"
						>
							{autoLabel}
						</button>
						<button
							type="button"
							onclick={() => (timeFormat = '12h')}
							class="border-x border-[var(--dash-border-input)] px-3 py-1.5 text-sm transition-colors {timeFormat ===
							'12h'
								? 'bg-[var(--dash-primary)] text-white'
								: 'bg-[var(--dash-card)] text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)]'}"
						>
							12-hour
						</button>
						<button
							type="button"
							onclick={() => (timeFormat = '24h')}
							class="px-3 py-1.5 text-sm transition-colors {timeFormat === '24h'
								? 'bg-[var(--dash-primary)] text-white'
								: 'bg-[var(--dash-card)] text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)]'}"
						>
							24-hour
						</button>
					</div>
					<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
						Controls how times are displayed across the app.
					</p>
				</div>

				{#if !timezone}
					<span class="text-xs text-[var(--dash-error)]">
						Pick a timezone — nothing is saved while this is empty.
					</span>
				{:else if displayField.status !== 'idle' || displayField.canUndo}
					<AutoSaveIndicator field={displayField} />
				{/if}
			</div>
		</Card>
	</div>

	<!-- Legal: the only place after signup that links the terms. The privacy
	     policy is also linked from Data & Settings → Privacy, next to the one
	     choice it governs; the terms belong to the account, so they live here. -->
	{#if data.legal}
		<Card padding="lg">
			<div class="flex items-start gap-3">
				<FontAwesomeIcon
					icon={faFileContract}
					class="mt-0.5 h-5 w-5 flex-shrink-0 text-[var(--dash-text-muted)]"
				/>
				<div class="space-y-1">
					<p class="text-sm font-medium text-[var(--dash-text)]">
						<a
							href={resolve('terms')}
							target="_blank"
							rel="noopener"
							class="text-[var(--dash-primary)] hover:underline"
						>
							Terms of service
						</a>
						<span class="text-[var(--dash-text-muted)]"> · </span>
						<a
							href={resolve('privacy')}
							target="_blank"
							rel="noopener"
							class="text-[var(--dash-primary)] hover:underline"
						>
							Privacy policy
						</a>
					</p>
					{#if data.legal.acceptedAt}
						<p class="text-xs text-[var(--dash-text-muted)]">
							You accepted the terms on {formatDate(data.legal.acceptedAt, {
								timezone: timezone || null
							})} (version {data.legal.acceptedVersion ?? data.legal.currentVersion}).
							{#if data.legal.acceptedVersion && data.legal.acceptedVersion !== data.legal.currentVersion}
								They have changed since; the current version is {data.legal.currentVersion}.
							{/if}
						</p>
					{/if}
					{#if data.specialCategories}
						<div class="mt-3 space-y-2 border-t border-[var(--dash-border)] pt-3">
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
									class="flex items-start gap-2 text-xs text-[var(--dash-text-secondary)] {data
										.secondFactor?.viewedByAdmin
										? 'opacity-60'
										: 'cursor-pointer'}"
								>
									<!-- A click only asks: the box changes once the dialog is confirmed. -->
									<input
										type="checkbox"
										checked={consentGiven}
										disabled={data.secondFactor?.viewedByAdmin}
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
										timezone: timezone || null
									})}.
								{:else}
									Needed before you can upload a CV or a document.
								{/if}
							</p>
						</div>
					{/if}
				</div>
			</div>
		</Card>
	{/if}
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
