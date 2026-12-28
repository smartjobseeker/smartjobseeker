<script lang="ts">
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faDesktop } from '@fortawesome/free-solid-svg-icons';

	import Card from '../../../components/Card.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import ConnectNewKey from './ConnectNewKey.svelte';
	import DeviceKeyList from './DeviceKeyList.svelte';
	import OpenInvites from './OpenInvites.svelte';
	import SetupInstructions from './SetupInstructions.svelte';
	import ShareDeviceModal from './ShareDeviceModal.svelte';
	import SharedDevices from './SharedDevices.svelte';
	import { deviceConnections } from './device-connections.svelte';
	import { formatRelativeTime, staleImage } from './device-format';
	import { deviceKeys } from './device-keys.svelte';
	import { deviceSetup } from './device-setup.svelte';
	import { deviceSharing } from './device-sharing.svelte';

	let { data }: { data: PageData } = $props();

	// Follows `data`: every change below ends in refreshAll().
	let apiKeys = $derived(data.apiKeys);
	let sharedDevices = $derived(data.sharedDevices);

	// In this order: the setup reads the time zone on mount, before the first poll.
	const setup = deviceSetup();
	const connections = deviceConnections(() => sharedDevices);
	const keys = deviceKeys(connections.pollOwned);
	const sharing = deviceSharing((message) => (keys.errorMessage = message));
	let preferredDevice = $derived(connections.preferredDevice);
	const sharedConnected = $derived(
		sharedDevices.some((share) => {
			const status = connections.getSharedDeviceStatus(share.api_key.id);
			return status && !status.ownerOnly;
		})
	);
</script>

<svelte:head>
	<title>My Devices - Job Import - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-4">
	<p class="text-sm text-[var(--dash-text-secondary)]">
		Connect a device to import jobs from your own IP address. Use the desktop app on your computer
		or a self-hosted Docker container on a NAS or server.
		<a
			href={resolve('/(site)/guide/[slug]', { slug: 'devices' })}
			target="_blank"
			rel="noopener"
			class="text-[var(--dash-primary)] hover:underline"
		>
			How devices &amp; sharing work →
		</a>
	</p>

	<!-- Connection Status -->
	<Card padding="md">
		<div class="flex items-center justify-between">
			<div class="flex items-center gap-3">
				<span class={preferredDevice ? 'text-green-500' : 'text-[var(--dash-text-muted)]'}>
					<FontAwesomeIcon icon={faDesktop} class="h-4 w-4" />
				</span>
				<div>
					<p class="flex flex-wrap items-center gap-2 font-medium text-[var(--dash-text)]">
						{#if connections.status === 'checking'}
							Checking connection...
						{:else if preferredDevice}
							<span>{preferredDevice.apiKeyName}</span>
							<span
								class="w-fit rounded-full bg-[var(--dash-success-light)] px-2 py-0.5 text-xs text-[var(--dash-success)]"
							>
								Connected
							</span>
						{:else}
							{sharedConnected ? 'No Device of Your Own Connected' : 'No Device Connected'}
						{/if}
					</p>
					{#if preferredDevice}
						<p class="text-sm text-[var(--dash-text-muted)]">
							v{preferredDevice.clientVersion}
							{#if staleImage(preferredDevice)}
								&middot; <span
									title="The container image is older than the app code. Pull a new image to update Chrome, Node and the base OS."
								>
									image v{staleImage(preferredDevice)}
								</span>
							{/if}
							&middot; connected {formatRelativeTime(preferredDevice.connectedAt)}
						</p>
					{:else if connections.status !== 'checking'}
						<p class="text-sm text-[var(--dash-text-muted)]">
							{sharedConnected
								? 'Choose the shared device below on the page of each task it should run, or follow the setup steps to connect your own'
								: 'Follow the setup steps below to connect'}
						</p>
					{/if}
				</div>
			</div>
			{#if connections.status === 'checking'}
				<Spinner size="w-4 h-4" color="var(--dash-text-muted)" />
			{/if}
		</div>
	</Card>

	<SetupInstructions {data} {setup} />

	<ConnectNewKey {keys} {setup} {connections} />

	<!-- Error Message -->
	{#if keys.errorMessage}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{keys.errorMessage}</p>
		</div>
	{/if}

	<DeviceKeyList {apiKeys} {keys} {connections} openShareModal={sharing.open} />

	<OpenInvites invites={data.openInvites} />

	<SharedDevices {sharedDevices} {connections} />
</div>

<ShareDeviceModal {apiKeys} {sharing} {connections} />
