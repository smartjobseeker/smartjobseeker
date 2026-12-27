<script lang="ts">
	// The text to paste for each way of running sjs-browser in Docker, a tab each.
	// The choice is the page's: the setup steps and the new key's card share it.
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faEllipsisVertical } from '@fortawesome/free-solid-svg-icons';
	import CopyButton from '../../../components/CopyButton.svelte';
	import { DOCKER_METHODS, dockerInstallText } from '#lib/devices/docker-install.ts';
	import type { DeviceSetup } from './device-setup.svelte';

	let { setup, deviceKey }: { setup: DeviceSetup; deviceKey: string } = $props();

	const text = $derived(
		dockerInstallText(setup.dockerMethod, {
			serverUrl: setup.sjsBrowserUrl,
			deviceKey,
			env: setup.deviceEnv,
			updateCode: setup.updateCode,
			updateImage: setup.updateImage
		})
	);
</script>

<div
	role="tablist"
	aria-label="How to run it"
	class="mb-2 inline-flex overflow-hidden rounded-md border border-[var(--dash-border)] text-xs"
>
	{#each DOCKER_METHODS as method, i (method.id)}
		<button
			type="button"
			role="tab"
			aria-selected={setup.dockerMethod === method.id}
			onclick={() => (setup.dockerMethod = method.id)}
			class="px-3 py-1.5 transition-colors {i > 0
				? 'border-l border-[var(--dash-border)]'
				: ''} {setup.dockerMethod === method.id
				? 'bg-[var(--dash-primary)]/10 font-medium text-[var(--dash-primary)]'
				: 'text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)]'}"
		>
			{method.label}
		</button>
	{/each}
</div>

<p class="mb-2 text-xs text-[var(--dash-text-secondary)]">
	{#if setup.dockerMethod === 'compose'}
		Save this as <code class="rounded bg-[var(--dash-bg)] px-1">docker-compose.yml</code> and run
		<code class="rounded bg-[var(--dash-bg)] px-1">docker compose up -d</code> next to it. On Synology,
		paste it into a new project in Container Manager.
	{:else if setup.dockerMethod === 'run'}
		Run this on the machine itself, in a terminal or over SSH.
	{:else}
		For TrueNAS 24.10 or newer. Go to <strong>Apps → Discover Apps</strong>, open the
		<FontAwesomeIcon icon={faEllipsisVertical} class="h-3 w-3" title="three dots" /> menu and choose
		<strong>Install via YAML</strong>. Name the app
		<code class="rounded bg-[var(--dash-bg)] px-1">sjs-browser</code>, paste this under
		<strong>Custom Config</strong> and save.
	{/if}
</p>

<label class="mb-2 flex items-start gap-2 text-xs text-[var(--dash-text-secondary)]">
	<input type="checkbox" class="mt-0.5" bind:checked={setup.updateCode} />
	<span>
		<span class="text-[var(--dash-text)]">Update the SJS code automatically</span>. Recommended: a
		device that falls behind can stop working with the server.
	</span>
</label>
{#if setup.dockerMethod !== 'truenas'}
	<label class="mb-2 flex items-start gap-2 text-xs text-[var(--dash-text-secondary)]">
		<input type="checkbox" class="mt-0.5" bind:checked={setup.updateImage} />
		<span>
			<span class="text-[var(--dash-text)]">Also update Chrome automatically</span>, at night. Adds
			<a
				href="https://github.com/nicholas-fedor/watchtower"
				target="_blank"
				rel="noopener"
				class="underline"
			>
				Watchtower
			</a>, a separate open-source tool. It only updates this container, but it needs full control
			of Docker on that machine.
		</span>
	</label>
{/if}

<div class="relative">
	<div
		class="overflow-x-auto rounded-lg bg-[var(--dash-bg)] p-3 pr-10 font-mono text-xs text-[var(--dash-text-secondary)]"
	>
		<pre class="whitespace-pre">{text}</pre>
	</div>
	<div class="absolute top-2 right-2">
		<CopyButton {text} />
	</div>
</div>

{#if setup.dockerMethod === 'truenas'}
	<p class="mt-2 text-xs text-[var(--dash-text-secondary)]">
		To change something later, edit the app. Deleting it also deletes its storage, with the sites
		you signed in to in that browser.
	</p>
{/if}
