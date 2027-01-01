<script lang="ts">
	// The user's device keys, with the form that makes a new one.
	import type { PageData } from './$types';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faKey, faPlus } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import DeviceKeyRow from './DeviceKeyRow.svelte';
	import type { DeviceConnections } from './device-connections.svelte';
	import type { DeviceKeys } from './device-keys.svelte';

	let {
		apiKeys,
		keys,
		connections,
		openShareModal
	}: {
		apiKeys: PageData['apiKeys'];
		keys: DeviceKeys;
		connections: DeviceConnections;
		openShareModal: (keyId: number) => void;
	} = $props();

	// What waits for an answer first, what is revoked last.
	function rank(key: (typeof apiKeys)[number]): number {
		if (key.awaits_confirmation) return 0;
		return key.revoked ? 2 : 1;
	}
	let sortedApiKeys = $derived([...apiKeys].sort((a, b) => rank(a) - rank(b)));

	// Cleanup hints. A key gets flagged when:
	//   - duplicate: another non-revoked key shares the same name (leftover
	//     from the pre-user-wide era where the same physical device often
	//     registered once per profile)
	//   - stale: never used and created more than 7 days ago, OR last_used
	//     was more than 30 days ago
	// These don't auto-delete — they just tag the row so the user knows
	// which ones are safe to clean up.
	const STALE_NEVER_USED_DAYS = 7;
	const STALE_LAST_USED_DAYS = 30;

	let duplicateNames = $derived.by(() => {
		const counts = new SvelteMap<string, number>();
		for (const k of apiKeys) {
			if (k.revoked) continue;
			counts.set(k.name, (counts.get(k.name) ?? 0) + 1);
		}
		const dupes = new SvelteSet<string>();
		for (const [name, count] of counts) {
			if (count > 1) dupes.add(name);
		}
		return dupes;
	});

	function isStale(key: (typeof apiKeys)[number]): boolean {
		if (key.revoked) return false;
		const now = Date.now();
		const created = key.date_created ? new Date(key.date_created).getTime() : 0;
		const lastUsed = key.last_used ? new Date(key.last_used).getTime() : null;
		if (lastUsed === null) {
			return now - created > STALE_NEVER_USED_DAYS * 24 * 3600 * 1000;
		}
		return now - lastUsed > STALE_LAST_USED_DAYS * 24 * 3600 * 1000;
	}

	function isDuplicate(key: (typeof apiKeys)[number]): boolean {
		return !key.revoked && duplicateNames.has(key.name);
	}
	let visibleKeyId = $state<number | null>(null);

	// Overflow menu
	let menuOpenKeyId = $state<number | null>(null);
</script>

<!-- Device Keys -->
<Card>
	<div class="flex items-center justify-between border-b border-[var(--dash-border)] p-4">
		<div class="flex items-center gap-2">
			<FontAwesomeIcon icon={faKey} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
			<h2 class="font-medium text-[var(--dash-text)]">Device Keys</h2>
		</div>
		{#if !keys.showAddForm}
			<button
				type="button"
				onclick={() => {
					keys.showAddForm = true;
				}}
				class="flex items-center gap-1.5 rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
			>
				<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
				<span>New Key</span>
			</button>
		{/if}
	</div>

	{#if keys.showAddForm}
		<div class="border-b border-[var(--dash-border)] bg-[var(--dash-bg)] p-4">
			<div class="flex items-end gap-3">
				<div class="flex-1">
					<label for="key-name" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
						Key Name
					</label>
					<input
						type="text"
						id="key-name"
						bind:value={keys.newKeyName}
						placeholder="e.g., My Laptop, NAS"
						class="w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						onkeydown={(e) => {
							if (e.key === 'Enter') keys.createApiKey();
						}}
					/>
				</div>
				<button
					type="button"
					onclick={keys.createApiKey}
					disabled={keys.isCreating || !keys.newKeyName.trim()}
					class="rounded-md bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
				>
					{#if keys.isCreating}
						<Spinner size="w-4 h-4" />
					{:else}
						Create
					{/if}
				</button>
				<button
					type="button"
					onclick={() => {
						keys.showAddForm = false;
						keys.newKeyName = '';
					}}
					class="rounded-md border border-[var(--dash-border)] px-3 py-2 text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
				>
					Cancel
				</button>
			</div>
		</div>
	{/if}

	{#if apiKeys.length === 0}
		<div class="p-8 text-center text-[var(--dash-text-secondary)]">
			<FontAwesomeIcon icon={faKey} class="mb-2 h-8 w-8 opacity-30" />
			<p>No devices yet. Sign in from the desktop app, or create a key for Docker.</p>
		</div>
	{:else}
		<div class="divide-y divide-[var(--dash-border)]">
			{#each sortedApiKeys as key (key.id)}
				<DeviceKeyRow
					{key}
					deviceStatus={connections.getDeviceStatus(key.id)}
					{isDuplicate}
					{isStale}
					{keys}
					bind:menuOpenKeyId
					bind:visibleKeyId
					{openShareModal}
				/>
			{/each}
		</div>
	{/if}
</Card>
