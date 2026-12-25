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
		preferredDevice
	}: Required<
		Pick<
			SearchTaskFieldsProps,
			'localBrowserAllowed' | 'devices' | 'desktopConnected' | 'preferredDevice'
		>
	> & { fields: TaskFields } = $props();

	const { browserConfigField, isTunnelMode } = $derived(fields);
</script>

<div class="space-y-3">
	<BrowserProviderToggle
		bind:value={fields.browserProvider}
		bind:sjsBrowserApiKey={fields.sjsBrowserApiKey}
		{localBrowserAllowed}
		{devices}
	/>
	<div class="mt-1 min-h-[1rem]">
		<AutoSaveIndicator field={browserConfigField} />
	</div>

	<!-- Desktop connection status -->
	{#if isTunnelMode && desktopConnected !== null}
		<div
			class="
              flex items-center gap-2 text-xs {isTunnelMode && !desktopConnected
				? 'text-amber-600'
				: 'text-[var(--dash-text-secondary)]'}
            "
		>
			<FontAwesomeIcon
				icon={faDesktop}
				class="h-3 w-3 {desktopConnected ? 'text-green-500' : ''}"
			/>
			{#if preferredDevice}
				{preferredDevice.apiKeyName}
				{#if preferredDevice.isShared && preferredDevice.ownerLabel}
					<span class="text-[var(--dash-text-muted)]">
						(shared by {preferredDevice.ownerLabel})
					</span>
				{/if}
			{:else if desktopConnected}
				Device connected
			{:else}
				No device connected — <a
					href={resolve('jobs/import/devices')}
					class="underline hover:text-amber-700"
				>
					Setup guide
				</a>
			{/if}
		</div>
	{/if}
</div>
