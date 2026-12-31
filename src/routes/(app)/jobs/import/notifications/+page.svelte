<script lang="ts">
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { page } from '$app/state';
	import { SvelteDate } from 'svelte/reactivity';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faEnvelope, faRotateLeft } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import ConfirmModal from '../../../profile/components/ConfirmModal.svelte';
	import ToggleSwitch from '../../../components/ToggleSwitch.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { autoSaveField, diffPayload, recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import { formatTzLabel, TIMEZONE_OPTIONS, unlistedTimezone } from '#lib/timezone.ts';
	import {
		buildHourOptions,
		formatDateShort as fmtDateShort,
		formatTimeShort
	} from '#lib/format-date.ts';
	import type { TimeFormat } from '#lib/format-date.ts';

	let { data }: { data: PageData } = $props();

	// The settings start from the server's once, at mount, and own their values
	// from then on: they save themselves, and nothing else writes them while
	// the page is open.
	const digest = untrack(() => data.emailDigest);
	let digestEnabled = $state(digest.enabled);
	let confirmingOff = $state(false);
	/** Which card shows that the settings were saved. */
	let changedCard = $state<'enabled' | 'schedule' | 'score'>('enabled');
	let digestFrequency = $state(digest.frequency_days);
	let digestMinScore = $state(digest.min_score);
	let digestPreferredHour = $state(digest.preferred_hour);
	let digestTimezone = $state(digest.timezone || '');
	let digestError = $state('');
	let sendingNow = $state(false);
	let sendNowResult = $state<{ sent_to: string[]; job_count: number } | null>(null);
	let resettingLastSent = $state(false);

	const lastSentDate = $derived(
		data.emailDigest.last_sent_at ? new Date(data.emailDigest.last_sent_at) : null
	);
	const nextSendDate = $derived.by(() => {
		if (!lastSentDate) return null;
		const next = new SvelteDate(lastSentDate);
		next.setDate(next.getDate() + digestFrequency);
		// Snap to the preferred hour in the user's timezone
		const tz = digestTimezone || undefined;
		try {
			// Get the current date parts in the user's timezone for the "next" date
			const parts = new Intl.DateTimeFormat('en-US', {
				timeZone: tz,
				year: 'numeric',
				month: '2-digit',
				day: '2-digit',
				hour: '2-digit',
				hour12: false
			}).formatToParts(next);
			const get = (type: string) => parseInt(parts.find((p) => p.type === type)?.value ?? '0', 10);
			// Build a date at the preferred hour in the user's timezone
			const probe = new Date(
				Date.UTC(get('year'), get('month') - 1, get('day'), digestPreferredHour)
			);
			// Adjust for timezone offset
			const utcStr = probe.toLocaleString('en-US', {
				timeZone: 'UTC',
				hour12: false
			});
			const tzStr = probe.toLocaleString('en-US', {
				timeZone: tz,
				hour12: false
			});
			const offsetMs = new Date(utcStr).getTime() - new Date(tzStr).getTime();
			const snapped = new Date(probe.getTime() + offsetMs);
			// If that's in the past, move to next day
			if (snapped <= new Date()) {
				return new Date(snapped.getTime() + 86400_000);
			}
			return snapped;
		} catch {
			// Fallback to browser timezone
			next.setHours(digestPreferredHour, 0, 0, 0);
			if (next <= new Date()) next.setDate(next.getDate() + 1);
			return next;
		}
	});

	function formatRelative(date: Date): string {
		const now = new Date();
		const diffMs = date.getTime() - now.getTime();
		const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));

		if (diffDays === 0) return 'Today';
		if (diffDays === 1) return 'Tomorrow';
		if (diffDays === -1) return 'Yesterday';
		if (diffDays < -1) return `${Math.abs(diffDays)} days ago`;
		return `In ${diffDays} days`;
	}

	const timeFormat = $derived((page.data as { timeFormat: TimeFormat }).timeFormat);

	function formatTime(date: Date): string {
		return formatTimeShort(date, timeFormat, {
			timezone: digestTimezone || null
		});
	}

	function formatDateShort(date: Date): string {
		return fmtDateShort(date, { timezone: digestTimezone || null });
	}

	const FREQUENCY_OPTIONS = [
		{ value: 1, label: 'Every day' },
		{ value: 2, label: 'Every 2 days' },
		{ value: 3, label: 'Every 3 days' },
		{ value: 5, label: 'Every 5 days' },
		{ value: 7, label: 'Every week' },
		{ value: 14, label: 'Every 2 weeks' }
	];

	const SCORE_OPTIONS = [
		{ value: 50, label: '50+ all decent matches' },
		{ value: 60, label: '60+ moderate matches' },
		{ value: 70, label: '70+ good matches' },
		{ value: 80, label: '80+ strong matches' },
		{ value: 90, label: '90+ excellent matches only' }
	];

	const HOUR_OPTIONS = $derived(buildHourOptions(timeFormat));

	// Auto-detect timezone from browser if none is saved
	$effect(() => {
		if (!digestTimezone) {
			try {
				const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
				if (detected) digestTimezone = detected;
			} catch {
				// ignore
			}
		}
	});

	// The whole digest config is one PATCH, so it's one auto-saved field with a
	// single undo window rather than six racing indicators.
	type DigestSettings = {
		enabled: boolean;
		frequencyDays: number;
		minScore: number;
		preferredHour: number;
		timezone: string;
	};
	/** Form state as the API expects it. Both sides of the diff go through here. */
	function digestBody(v: DigestSettings) {
		return {
			enabled: v.enabled,
			frequency_days: v.frequencyDays,
			min_score: v.minScore,
			preferred_hour: v.preferredHour,
			timezone: v.timezone || undefined
		};
	}
	const digestField = autoSaveField<DigestSettings>({
		armOnInteraction: true,
		initial: {
			enabled: digest.enabled,
			frequencyDays: digest.frequency_days,
			minScore: digest.min_score,
			preferredHour: digest.preferred_hour,
			timezone: digest.timezone || ''
		},
		save: async (v, prev) => {
			const changed = diffPayload(digestBody(v), digestBody(prev));
			if (Object.keys(changed).length === 0) return;

			const res = await fetch(`/api/profile/${data.profileId}/email-digest`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(changed)
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				throw new Error(body.message || `Error ${res.status}`);
			}
		},
		onSaved: (v) => {
			digestEnabled = v.enabled;
			digestFrequency = v.frequencyDays;
			digestMinScore = v.minScore;
			digestPreferredHour = v.preferredHour;
			digestTimezone = v.timezone;
		},
		equal: recordsEqual
	});
	$effect(() =>
		digestField.set({
			enabled: digestEnabled,
			frequencyDays: digestFrequency,
			minScore: digestMinScore,
			preferredHour: digestPreferredHour,
			timezone: digestTimezone
		})
	);

	async function sendDigestNow() {
		if (!confirm('Send your top matches now?')) return;
		sendingNow = true;
		digestError = '';
		sendNowResult = null;

		try {
			const res = await fetch(`/api/profile/${data.profileId}/email-digest`, {
				method: 'POST'
			});

			if (!res.ok) {
				const body = await res.json().catch(() => ({
					message: 'Failed to send'
				}));
				digestError = body.message || `Error ${res.status}`;
				return;
			}

			const result = await res.json();
			sendNowResult = result;
			data.emailDigest.last_sent_at = new Date().toISOString();
			setTimeout(() => (sendNowResult = null), 5000);
		} catch {
			digestError = 'Network error, please try again';
		} finally {
			sendingNow = false;
		}
	}

	async function resetLastSent() {
		if (
			!confirm(
				`Reset last sent date to ${digestFrequency} day${digestFrequency === 1 ? '' : 's'} ago?`
			)
		)
			return;
		resettingLastSent = true;
		digestError = '';

		try {
			const res = await fetch(`/api/profile/${data.profileId}/email-digest`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ reset_last_sent: true })
			});

			if (!res.ok) {
				const body = await res.json().catch(() => ({
					message: 'Failed to reset'
				}));
				digestError = body.message || `Error ${res.status}`;
				return;
			}

			// Update the local state to reflect the reset
			const resetDate = new Date(Date.now() - digestFrequency * 86400_000);
			data.emailDigest.last_sent_at = resetDate.toISOString();
		} catch {
			digestError = 'Network error, please try again';
		} finally {
			resettingLastSent = false;
		}
	}
</script>

<svelte:head>
	<title>Top Matches by Email - Smart Job Seeker</title>
</svelte:head>

<!-- One choice of a few, drawn like the ones on Job Preferences. -->
{#snippet choice(label: string, picked: boolean, onpick: () => void)}
	<button
		type="button"
		onclick={onpick}
		aria-pressed={picked}
		class="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors {picked
			? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
			: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] enabled:hover:border-[var(--dash-text-muted)]'}"
	>
		<span
			class="flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded-full border {picked
				? 'border-[var(--dash-primary)]'
				: 'border-[var(--dash-border)]'}"
		>
			{#if picked}
				<span class="h-2 w-2 rounded-full bg-[var(--dash-primary)]"></span>
			{/if}
		</span>
		{label}
	</button>
{/snippet}

<!-- The settings save as one, so the card that was changed last says so. -->
{#snippet saved(card: typeof changedCard)}
	{#if changedCard === card && (digestField.status !== 'idle' || digestField.canUndo)}
		<div class="mt-3">
			<AutoSaveIndicator field={digestField} />
		</div>
	{/if}
{/snippet}

<div class="space-y-4" use:armOn={digestField.arm}>
	<!-- On or off, and where they go -->
	<Card padding="responsive">
		<ToggleSwitch
			bind:checked={digestEnabled}
			label="Top matches by email"
			description="Get your best new jobs in your inbox, as often as you like"
			onclick={(e) => {
				changedCard = 'enabled';
				if (!digestEnabled) return;
				e.preventDefault();
				confirmingOff = true;
			}}
		/>
		<!-- The account's address and no other. A digest carries the applicant's
		     matches, so it goes where the account was verified, not to an address
		     typed into a profile. -->
		<div
			class="mt-4 border-t border-[var(--dash-border)] pt-4 transition-opacity {digestEnabled
				? ''
				: 'opacity-50'}"
		>
			<p class="text-sm break-words text-[var(--dash-text)]">
				Sent to <span class="font-semibold">{data.emailDigest.account_email}</span>
			</p>
			<p class="mt-2 text-xs text-[var(--dash-text-muted)]">
				<a
					href="{resolve('settings')}#account-email"
					class="text-[var(--dash-primary)] hover:underline"
				>
					Change in Account Settings
				</a>
			</p>
		</div>
		{@render saved('enabled')}
	</Card>

	<!-- Off, the settings stay in sight but can't be changed. -->
	<fieldset
		disabled={!digestEnabled}
		class="min-w-0 space-y-4 transition-opacity {digestEnabled ? '' : 'opacity-50'}"
	>
		<!-- Schedule -->
		<Card padding="responsive">
			<h3 class="font-medium text-[var(--dash-text)]">Schedule</h3>
			<p class="mt-0.5 mb-4 text-xs text-[var(--dash-text-muted)]">
				How often they come, and at what time. The timezone applies to all your profiles.
			</p>
			<div class="flex flex-wrap gap-2">
				{#each FREQUENCY_OPTIONS as opt (opt.value)}
					{@render choice(opt.label, digestFrequency === opt.value, () => {
						changedCard = 'schedule';
						digestFrequency = opt.value;
					})}
				{/each}
			</div>
			<div class="mt-4 flex max-w-md flex-wrap gap-3">
				<select
					id="digest-hour"
					aria-label="Time"
					bind:value={digestPreferredHour}
					onchange={() => (changedCard = 'schedule')}
					class="rounded-md border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 text-sm text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:outline-none"
					style="--tw-ring-color: var(--dash-primary);"
				>
					{#each HOUR_OPTIONS as opt (opt.value)}
						<option value={opt.value}>{opt.label}</option>
					{/each}
				</select>
				<select
					id="digest-timezone"
					aria-label="Timezone"
					bind:value={digestTimezone}
					onchange={() => (changedCard = 'schedule')}
					class="min-w-0 flex-1 truncate rounded-md border border-[var(--dash-border-input)] bg-[var(--dash-card)] px-3 py-2 text-sm text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:outline-none"
					style="--tw-ring-color: var(--dash-primary);"
				>
					<option value="">Select timezone...</option>
					{#if unlistedTimezone(digestTimezone)}
						<option value={digestTimezone}>{formatTzLabel(digestTimezone)}</option>
					{/if}
					{#each TIMEZONE_OPTIONS as group (group.group)}
						<optgroup label={group.group}>
							{#each group.zones as tz (tz)}
								<option value={tz}>{formatTzLabel(tz)}</option>
							{/each}
						</optgroup>
					{/each}
				</select>
			</div>
			{@render saved('schedule')}

			<div
				class="mt-4 flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-[var(--dash-border)] pt-4 text-sm"
			>
				{#if lastSentDate}
					<div>
						<p class="text-xs text-[var(--dash-text-muted)]">
							Last sent
							<button
								type="button"
								onclick={resetLastSent}
								disabled={resettingLastSent}
								title="Reset last sent date"
								class="ml-1 transition-colors enabled:hover:text-[var(--dash-primary)]"
							>
								<FontAwesomeIcon
									icon={faRotateLeft}
									class="h-3 w-3 {resettingLastSent ? 'animate-spin' : ''}"
								/>
							</button>
						</p>
						<p class="text-[var(--dash-text)]">
							{formatRelative(lastSentDate)}
							{formatTime(lastSentDate)}
							<span class="text-[var(--dash-text-secondary)]">
								({formatDateShort(lastSentDate)})
							</span>
						</p>
					</div>
				{/if}
				{#if digestEnabled && nextSendDate}
					<div>
						<p class="text-xs text-[var(--dash-text-muted)]">Next</p>
						<p class="text-[var(--dash-text)]">
							{formatRelative(nextSendDate)}
							{formatTime(nextSendDate)}
							<span class="text-[var(--dash-text-secondary)]">
								({formatDateShort(nextSendDate)})
							</span>
						</p>
					</div>
				{/if}
				<button
					type="button"
					onclick={sendDigestNow}
					disabled={sendingNow}
					class="flex items-center gap-2 rounded-lg border border-[var(--dash-border-input)] px-4 py-2 text-sm font-medium text-[var(--dash-text)] transition-colors enabled:hover:bg-[var(--dash-hover)] disabled:cursor-not-allowed {sendingNow
						? 'opacity-50'
						: ''}"
				>
					{#if sendingNow}
						<Spinner size="w-4 h-4" />
					{:else}
						<FontAwesomeIcon icon={faEnvelope} class="h-4 w-4" />
					{/if}
					Send now
				</button>
			</div>
			{#if digestError}
				<p class="mt-3 text-sm" style="color: var(--dash-error);">{digestError}</p>
			{/if}
			{#if sendNowResult}
				<p class="mt-3 text-sm" style="color: var(--dash-success, #16a34a);">
					Sent {sendNowResult.job_count} job{sendNowResult.job_count === 1 ? '' : 's'} to {sendNowResult.sent_to.join(
						', '
					)}
				</p>
			{/if}
		</Card>

		<!-- Minimum score -->
		<Card padding="responsive">
			<h3 class="font-medium text-[var(--dash-text)]">Minimum match score</h3>
			<p class="mt-0.5 mb-4 text-xs text-[var(--dash-text-muted)]">
				Only jobs with this score or higher are in the email
			</p>
			<div class="flex flex-wrap gap-2">
				{#each SCORE_OPTIONS as opt (opt.value)}
					{@render choice(opt.label, digestMinScore === opt.value, () => {
						changedCard = 'score';
						digestMinScore = opt.value;
					})}
				{/each}
			</div>
			{@render saved('score')}
		</Card>

		<!-- Pay: Job Preferences' setting, said here because it decides what the email leaves out -->
		<Card padding="responsive">
			<h3 class="font-medium text-[var(--dash-text)]">Pay</h3>
			<p class="mt-0.5 text-xs text-[var(--dash-text-muted)]">
				{#if data.pay.hideBelowAsk}
					Jobs paying {data.pay.tolerancePct > 0
						? `more than ${data.pay.tolerancePct}% below`
						: 'below'} your ask are left out, and the email says how many.
				{:else}
					Jobs paying below your ask are included.
				{/if}
				Change this in
				<a
					href={resolve('/(app)/jobs/import/config')}
					class="text-[var(--dash-primary)] hover:underline"
				>
					Job Preferences
				</a>.
			</p>
		</Card>
	</fieldset>
</div>

<ConfirmModal
	isOpen={confirmingOff}
	title="Turn off these emails?"
	message="You won't get your top matches by email any more. Your settings are kept for when you turn it back on."
	confirmLabel="Turn off"
	onCancel={() => (confirmingOff = false)}
	onConfirm={() => {
		confirmingOff = false;
		digestEnabled = false;
	}}
/>
