<script lang="ts">
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCog, faHouseSignal } from '@fortawesome/free-solid-svg-icons';

	interface Device {
		apiKeyId: number;
		apiKeyName: string;
		connected: boolean;
		/** Shared with the user, and it runs only its owner's imports. */
		ownerOnly?: boolean;
	}

	interface Props {
		value: string | null;
		sjsBrowserApiKey?: number | null;
		devices?: Device[];
		localBrowserAllowed?: boolean;
		disabled?: boolean;
		onchange?: (value: string | null) => void;
	}

	let {
		value = $bindable(),
		sjsBrowserApiKey = $bindable(null),
		devices = [],
		localBrowserAllowed = false,
		disabled = false,
		onchange
	}: Props = $props();

	const connectedCount = $derived(devices.filter((d) => d.connected).length);

	function select(v: string | null) {
		if (disabled) return;
		value = v;
		onchange?.(v);
	}

	let deviceSelect = $state<HTMLSelectElement>();
	export function focusDevice() {
		deviceSelect?.scrollIntoView({ block: 'center' });
		deviceSelect?.focus({ preventScroll: true });
	}

	function selectDevice(e: Event) {
		const select = e.target as HTMLSelectElement;
		sjsBrowserApiKey = select.value ? parseInt(select.value, 10) : null;
	}
</script>

<div>
	<!-- With nothing to choose between, the choice is left out. -->
	{#if localBrowserAllowed || value !== 'tunnel'}
		<div class="flex items-center gap-2">
			<div class="flex overflow-hidden rounded-md border border-[var(--dash-border)]">
				<button
					type="button"
					{disabled}
					onclick={() => select('tunnel')}
					class="flex items-center gap-1.5 px-3 py-1.5 text-xs transition-colors disabled:opacity-60 {value ===
					'tunnel'
						? 'bg-[var(--dash-primary)] text-white'
						: 'bg-[var(--dash-bg)] text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)]'}"
				>
					<FontAwesomeIcon icon={faHouseSignal} class="h-3 w-3" />
					My device
					{#if connectedCount > 0}
						<span
							class="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-[var(--dash-success)]"
							title="{connectedCount} {connectedCount === 1 ? 'device' : 'devices'} online"
						></span>
					{/if}
				</button>
				{#if localBrowserAllowed}
					<button
						type="button"
						{disabled}
						onclick={() => select('local')}
						class="flex items-center gap-1.5 border-l border-[var(--dash-border)] px-3 py-1.5 text-xs transition-colors disabled:opacity-60 {value ===
						'local'
							? 'bg-[var(--dash-primary)] text-white'
							: 'bg-[var(--dash-bg)] text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)]'}"
					>
						<FontAwesomeIcon icon={faCog} class="h-3 w-3" />
						Local
					</button>
				{/if}
			</div>
		</div>
	{/if}

	{#if value === 'tunnel' && devices.length > 0}
		<div class={localBrowserAllowed ? 'mt-2' : ''}>
			<select
				bind:this={deviceSelect}
				aria-label="Device"
				{disabled}
				value={sjsBrowserApiKey ?? ''}
				onchange={selectDevice}
				class="max-w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1.5 text-sm text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
			>
				<option value="">Any connected device of mine</option>
				{#each devices as device (device.apiKeyId)}
					<option
						value={device.apiKeyId}
						disabled={device.ownerOnly && device.apiKeyId !== sjsBrowserApiKey}
					>
						{device.apiKeyName}{device.ownerOnly
							? " (runs only its owner's imports)"
							: device.connected
								? ''
								: ' (offline)'}
					</option>
				{/each}
			</select>
		</div>
	{/if}

	<p class="mt-2 text-xs text-[var(--dash-text-muted)] first:mt-0">
		{#if value === 'tunnel'}
			Imports run in the browser on your own device, with your own sign-ins.
		{:else if value === 'local'}
			Uses the server's own Chrome container. For development only.
		{:else}
			Uses the server's default browser.
		{/if}
	</p>
</div>
