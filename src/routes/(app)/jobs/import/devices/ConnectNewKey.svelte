<script lang="ts">
	// Connecting the device key just made: the key, a command with it filled in, and
	// whether the device is online yet.
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faTimes } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import CopyButton from '../../../components/CopyButton.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import type { DeviceConnections } from './device-connections.svelte';
	import type { DeviceKeys } from './device-keys.svelte';
	import type { DeviceSetup } from './device-setup.svelte';

	let {
		keys,
		setup,
		connections
	}: { keys: DeviceKeys; setup: DeviceSetup; connections: DeviceConnections } = $props();

	// Live wiring for the just-created device key: the tunnel poll surfaces the
	// device the instant it connects, so the setup wizard can confirm it.
	let newKeyConnected = $derived(
		keys.newlyCreatedKeyId !== null &&
			connections.devices.some((d) => d.apiKeyId === keys.newlyCreatedKeyId)
	);

	let newKeyDockerCmd = $derived(
		keys.newlyCreatedKey
			? `docker run -d --name sjs-browser --restart unless-stopped \\
  --shm-size 512m -v sjs_chrome_data:/data \\
  -e SJS_SERVER_URL="${setup.sjsBrowserUrl}" \\
  -e SJS_API_TOKEN="${keys.newlyCreatedKey}" \\
${setup.deviceRunLines}  gitaarik036/sjs-browser:latest`
			: ''
	);
</script>

<!-- Newly Created Key — connect wizard -->
{#if keys.newlyCreatedKey}
	<Card padding="lg">
		<div class="mb-3 flex items-start justify-between">
			<div>
				<h2 class="font-medium text-[var(--dash-text)]">
					Connect "{keys.newlyCreatedKeyName || 'your device'}"
				</h2>
				<p class="text-sm text-[var(--dash-text-secondary)]">
					<strong>Desktop app:</strong>
					{#if setup.desktopServer}
						choose the <strong>{setup.desktopServer}</strong> server, paste the device key below and click
						Connect.
					{:else}
						choose <strong>Custom</strong>, enter
						<code class="rounded bg-[var(--dash-bg)] px-1 text-xs">{setup.sjsBrowserUrl}</code>,
						paste the device key below and click Connect.
					{/if}
				</p>
				<p class="mt-1 text-sm text-[var(--dash-text-secondary)]">
					<strong>Docker:</strong> run the container below on your NAS or server; the key is already filled
					in.
				</p>
			</div>
			<button
				type="button"
				onclick={keys.dismissNewKey}
				class="ml-4 flex-shrink-0 text-[var(--dash-text-muted)] hover:text-[var(--dash-text)]"
				title="Dismiss"
			>
				<FontAwesomeIcon icon={faTimes} class="h-4 w-4" />
			</button>
		</div>

		<!-- Pre-filled docker command -->
		<div class="relative">
			<div
				class="overflow-x-auto rounded-lg bg-[var(--dash-bg)] p-3 pr-10 font-mono text-xs text-[var(--dash-text-secondary)]"
			>
				<pre class="whitespace-pre">{newKeyDockerCmd}</pre>
			</div>
			<div class="absolute top-2 right-2">
				<CopyButton text={newKeyDockerCmd} />
			</div>
		</div>

		<!-- Or use the raw key -->
		<div class="mt-2 flex items-center gap-2 text-xs">
			<span class="text-[var(--dash-text-muted)]">Device key:</span>
			<code
				class="min-w-0 flex-1 truncate rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 font-mono text-[var(--dash-text-secondary)]"
			>
				{keys.newlyCreatedKey}
			</code>
			<span class="shrink-0"><CopyButton text={keys.newlyCreatedKey} /></span>
		</div>

		<!-- Live connection status -->
		<div
			class="
          mt-3 flex items-center gap-2 rounded-lg px-3 py-2 text-sm {newKeyConnected
				? 'bg-[var(--dash-success-light)] text-[var(--dash-success)]'
				: 'bg-[var(--dash-bg)] text-[var(--dash-text-secondary)]'}
        "
		>
			{#if newKeyConnected}
				<span class="h-2 w-2 rounded-full bg-[var(--dash-success)]"></span>
				<span>Connected! Your device is online and ready to import.</span>
			{:else}
				<Spinner size="w-3.5 h-3.5" color="var(--dash-text-muted)" />
				<span>Waiting for your device to connect…</span>
			{/if}
		</div>
	</Card>
{/if}
