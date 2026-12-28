<script lang="ts">
	// Devices other people share with the user.
	import type { PageData } from './$types';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faShareAlt } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import type { DeviceConnections } from './device-connections.svelte';
	import { formatDate, formatRelativeTime, staleImage } from './device-format';

	let {
		sharedDevices,
		connections
	}: { sharedDevices: PageData['sharedDevices']; connections: DeviceConnections } = $props();
</script>

<!-- Devices Shared With You -->
{#if sharedDevices.length > 0}
	<Card>
		<div class="flex items-center gap-2 border-b border-[var(--dash-border)] p-4">
			<FontAwesomeIcon icon={faShareAlt} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
			<h2 class="font-medium text-[var(--dash-text)]">Shared with You</h2>
		</div>
		<div class="divide-y divide-[var(--dash-border)]">
			{#each sharedDevices as share (share.id)}
				{@const ownerLabel = share.api_key.owner?.name || share.api_key.owner?.email || 'Unknown'}
				{@const sharedStatus = connections.getSharedDeviceStatus(share.api_key.id)}
				<div class="flex items-center gap-3 p-4">
					<div
						class={`h-2 w-2 flex-shrink-0 rounded-full ${
							sharedStatus ? 'bg-[var(--dash-success)]' : 'bg-[var(--dash-text-muted)]'
						}`}
					></div>
					<div class="min-w-0 flex-1">
						<div class="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-2">
							<p class="truncate font-medium text-[var(--dash-text)]">
								{share.api_key.name}
							</p>
							{#if sharedStatus}
								<span
									class="w-fit rounded-full bg-[var(--dash-success-light)] px-2 py-0.5 text-xs text-[var(--dash-success)]"
								>
									Connected
								</span>
							{/if}
						</div>
						<p class="text-xs text-[var(--dash-text-muted)]">
							{#if sharedStatus}
								v{sharedStatus.clientVersion}
								{#if staleImage(sharedStatus)}
									&middot; <span
										title="The container image is older than the app code. Pull a new image to update Chrome, Node and the base OS."
									>
										image v{staleImage(sharedStatus)}
									</span>
								{/if}
								&middot; connected {formatRelativeTime(sharedStatus.connectedAt)}
								&middot; shared by {ownerLabel}
								{#if sharedStatus.ownerOnly}
									&middot; runs only its owner's imports for now
								{/if}
							{:else}
								Shared by {ownerLabel}
								{#if share.date_created}
									&middot; {formatDate(share.date_created)}
								{/if}
							{/if}
						</p>
					</div>
				</div>
			{/each}
		</div>
		<div
			class="border-t border-[var(--dash-border)] px-4 py-3 text-xs text-[var(--dash-text-secondary)]"
		>
			A shared device runs only the tasks you choose it for, on the task's page.
		</div>
	</Card>
{/if}
