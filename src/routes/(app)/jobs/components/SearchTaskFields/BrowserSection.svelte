<script lang="ts">
	// Which browser runs the task, and whether its device is there.
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faDesktop } from '@fortawesome/free-solid-svg-icons';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import BrowserProviderToggle from '../BrowserProviderToggle.svelte';
	import type { TaskFields } from './task-fields.svelte.ts';
	import type { SearchTaskFieldsProps } from './types';

	let {
		fields,
		localBrowserAllowed,
		devices,
		desktopConnected,
		preferredDevice,
		onOpenBrowser = null
	}: Required<
		Pick<
			SearchTaskFieldsProps,
			'localBrowserAllowed' | 'devices' | 'desktopConnected' | 'preferredDevice'
		>
	> &
		Pick<SearchTaskFieldsProps, 'onOpenBrowser'> & { fields: TaskFields } = $props();

	// A task that names no browser runs on the server's default, which is the
	// user's device wherever there is no other: the list of devices goes with it.
	const { browserConfigField, isTunnelMode } = $derived(fields);

	let toggle = $state<ReturnType<typeof BrowserProviderToggle>>();
	export function focusDevice() {
		toggle?.focusDevice();
	}
</script>

<div class="space-y-3">
	<BrowserProviderToggle
		bind:this={toggle}
		bind:value={
			() => (isTunnelMode ? 'tunnel' : fields.browserProvider),
			(chosen) => (fields.browserProvider = chosen)
		}
		bind:sjsBrowserApiKey={fields.sjsBrowserApiKey}
		{localBrowserAllowed}
		{devices}
	/>
	{#if browserConfigField.status !== 'idle' || browserConfigField.canUndo}
		<AutoSaveIndicator field={browserConfigField} />
	{/if}

	<!-- Desktop connection status -->
	{#if isTunnelMode && desktopConnected !== null}
		<div
			class="
              flex flex-wrap items-center gap-2 text-sm {isTunnelMode && !desktopConnected
				? 'text-amber-600'
				: 'text-[var(--dash-text-secondary)]'}
            "
		>
			<FontAwesomeIcon
				icon={faDesktop}
				class="h-3 w-3 {desktopConnected ? 'text-green-500' : ''}"
			/>
			{#if preferredDevice}
				{preferredDevice.apiKeyName} is connected
				{#if preferredDevice.isShared && preferredDevice.ownerLabel}
					<span class="text-[var(--dash-text-muted)]">
						(shared by {preferredDevice.ownerLabel})
					</span>
				{/if}
			{:else if desktopConnected}
				Device connected
			{:else if fields.sjsBrowserApiKey}
				This device is not connected. Turn it on, or choose another one above.
			{:else}
				No device is connected. <a
					href={resolve('jobs/import/devices')}
					class="underline hover:text-amber-700"
				>
					Connect one
				</a>
			{/if}
			{#if onOpenBrowser}
				<button
					type="button"
					onclick={onOpenBrowser}
					title="Open the site there without starting an import, to change its language for example"
					class="text-[var(--dash-primary)] hover:underline"
				>
					Open its browser
				</button>
			{/if}
		</div>
	{/if}
</div>
