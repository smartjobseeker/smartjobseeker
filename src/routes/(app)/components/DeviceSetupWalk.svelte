<script lang="ts">
	/*
	 * Getting Started's device step, walked in place: download the desktop
	 * app, make a device key, paste it in, and watch the device come online.
	 *
	 * Until 2026-12-08 the step was a sentence and a link to the Devices page,
	 * whose setup instructions serve someone managing devices more than
	 * someone who has never had one (pre-launch review 8.16). This is the
	 * short road for the common case, the desktop app on the computer in
	 * front of them; the container, more keys and sharing stay on the Devices
	 * page, which this links to.
	 *
	 * The tunnel status is polled while the step shows. Any own device coming
	 * online ends the walk, a key made earlier on the Devices page included,
	 * and the page reloads its data so the step ticks: the tunnel stamps the
	 * key's `last_used` on the handshake, which is what the home loader reads.
	 */
	import { onDestroy, onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { refreshAll } from '$app/navigation';
	import Spinner from '#lib/components/Spinner.svelte';
	import DesktopDownloads from '#lib/components/devices/DesktopDownloads.svelte';
	import type { DesktopDownloads as Downloads } from '#lib/server/desktop-release.ts';
	import {
		defaultDeviceName,
		desktopServerFor,
		tunnelUrlFor
	} from '#lib/devices/connect-target.ts';
	import CopyButton from './CopyButton.svelte';

	interface Props {
		downloads: Promise<Downloads>;
	}

	let { downloads }: Props = $props();

	let keyName = $state('My computer');
	let key = $state<string | null>(null);
	let creating = $state(false);
	let error = $state<string | null>(null);
	let connected = $state(false);

	// SSR answers for www; the browser corrects it on mount.
	let host = $state<string | null>(null);
	let desktopServer = $derived(desktopServerFor(host));
	let tunnelUrl = $derived(tunnelUrlFor(host));

	let poll: ReturnType<typeof setInterval> | null = null;

	function stopPolling() {
		if (poll) clearInterval(poll);
		poll = null;
	}

	async function checkConnected() {
		try {
			const res = await fetch('/api/tunnel/status');
			if (!res.ok) return;
			const status = (await res.json()) as { connected?: boolean };
			if (status.connected && !connected) {
				connected = true;
				stopPolling();
				// Give the handshake's last_used stamp a moment to land before
				// the home loader asks for it.
				setTimeout(() => void refreshAll(), 1500);
			}
		} catch {
			// The next tick tries again.
		}
	}

	onMount(() => {
		host = window.location.host;
		keyName = defaultDeviceName(navigator.userAgent);
		void checkConnected();
		poll = setInterval(checkConnected, 5000);
	});

	onDestroy(stopPolling);

	async function createKey() {
		const name = keyName.trim();
		if (!name) return;
		creating = true;
		error = null;
		try {
			const res = await fetch('/api/api-keys', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name })
			});
			const body = await res.json();
			if (!res.ok) {
				error = body.error || body.message || 'Could not create the device key.';
				return;
			}
			key = body.key;
		} catch {
			error = 'Could not create the device key.';
		} finally {
			creating = false;
		}
	}
</script>

{#snippet number(n: number, done: boolean)}
	<span
		class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold {done
			? 'bg-green-500/20 text-green-600'
			: 'bg-[var(--dash-primary-light)] text-[var(--dash-primary)]'}"
	>
		{n}
	</span>
{/snippet}

<ol class="mt-3 space-y-4 text-xs text-[var(--dash-text-secondary)]">
	<li class="flex gap-2.5">
		{@render number(1, connected)}
		<div class="min-w-0 flex-1">
			<p class="mb-2 font-medium text-[var(--dash-text)]">Download and install the desktop app</p>
			<DesktopDownloads {downloads} />
		</div>
	</li>

	<li class="flex gap-2.5">
		{@render number(2, key !== null || connected)}
		<div class="min-w-0 flex-1">
			<p class="mb-1 font-medium text-[var(--dash-text)]">Create a device key</p>
			{#if key}
				<p class="mb-1.5">Copy it for the next step. The Devices page can show it again later.</p>
				<div class="flex items-center gap-2">
					<code
						class="min-w-0 flex-1 truncate rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 font-mono"
					>
						{key}
					</code>
					<span class="shrink-0"><CopyButton text={key} title="Copy the device key" /></span>
				</div>
			{:else}
				<p class="mb-1.5">
					The key lets the app sign in as you. Its name tells your devices apart.
				</p>
				<form
					class="flex flex-wrap items-center gap-2"
					onsubmit={(e) => {
						e.preventDefault();
						void createKey();
					}}
				>
					<label class="sr-only" for="first-device-name">Device name</label>
					<input
						id="first-device-name"
						bind:value={keyName}
						maxlength="100"
						class="min-w-0 flex-1 rounded-md border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-xs text-[var(--dash-text)]"
					/>
					<button
						type="submit"
						disabled={creating || !keyName.trim()}
						class="rounded-md bg-[var(--dash-primary)] px-3 py-1 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
					>
						{creating ? 'Creating…' : 'Create key'}
					</button>
				</form>
				{#if error}
					<p class="mt-1.5 text-[var(--dash-error)]">{error}</p>
				{/if}
			{/if}
		</div>
	</li>

	<li class="flex gap-2.5">
		{@render number(3, connected)}
		<div class="min-w-0 flex-1">
			<p class="mb-1 font-medium text-[var(--dash-text)]">Connect</p>
			<p class="mb-2">
				{#if desktopServer}
					In the app, choose the <strong>{desktopServer}</strong> server, paste the key and click
					<strong>Connect</strong>.
				{:else}
					In the app, choose <strong>Custom</strong>, enter
					<code class="rounded bg-[var(--dash-bg)] px-1">{tunnelUrl}</code>
					as the server, paste the key and click <strong>Connect</strong>.
				{/if}
			</p>
			<div
				class="flex items-center gap-2 rounded-lg px-3 py-2 {connected
					? 'bg-[var(--dash-success-light)] text-[var(--dash-success)]'
					: 'bg-[var(--dash-bg)]'}"
				role="status"
			>
				{#if connected}
					<span class="h-2 w-2 rounded-full bg-[var(--dash-success)]"></span>
					<span>Connected. Your device is online and ready for job searches.</span>
				{:else}
					<Spinner size="w-3.5 h-3.5" color="var(--dash-text-muted)" />
					<span>Waiting for your device to connect…</span>
				{/if}
			</div>
		</div>
	</li>
</ol>

<p class="mt-3 text-xs text-[var(--dash-text-muted)]">
	Running it on a NAS or a server instead, or sharing a device? See the
	<a
		href={resolve('/(app)/jobs/import/devices')}
		class="text-[var(--dash-primary)] hover:underline"
	>
		Devices page
	</a>.
</p>
