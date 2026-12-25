/**
 * Which devices are connected right now: the user's own, the ones shared with them, and
 * the one an import would use. Asked for every five seconds.
 *
 * Call it while a component sets up. It starts polling when that component mounts, and
 * stops when it goes.
 */
import { onDestroy, onMount } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import type { PageData } from './$types';
import type { DeviceStatus, PreferredDevice } from './device-format';

export function deviceConnections(sharedDevices: () => PageData['sharedDevices']) {
	let connectedDevices = $state<DeviceStatus[]>([]);
	// Replaced as a whole on every poll, so a plain Map is enough.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	let sharedDeviceStatuses = $state<Map<number, DeviceStatus>>(new Map());
	let preferredDevice = $state<PreferredDevice | null>(null);
	let sjsBrowserStatus = $state<string>('checking');
	let statusPollInterval: ReturnType<typeof setInterval> | null = null;

	function getDeviceStatus(apiKeyId: number): DeviceStatus | undefined {
		return connectedDevices.find((d) => d.apiKeyId === apiKeyId);
	}

	function getSharedDeviceStatus(apiKeyId: number): DeviceStatus | undefined {
		return sharedDeviceStatuses.get(apiKeyId);
	}

	async function pollOwnedSjsBrowserStatus() {
		try {
			const res = await fetch(`/api/tunnel/status`);
			const status = await res.json();
			connectedDevices = status.devices || [];
			sjsBrowserStatus = status.connected ? 'connected' : 'disconnected';
		} catch {
			sjsBrowserStatus = 'unavailable';
			connectedDevices = [];
		}
	}

	// Shared devices each belong to a different owner profile, so poll them per-key.
	async function pollSharedDeviceStatuses() {
		if (sharedDevices().length === 0) {
			// eslint-disable-next-line svelte/prefer-svelte-reactivity
			if (sharedDeviceStatuses.size > 0) sharedDeviceStatuses = new Map();
			return;
		}
		const results = await Promise.all(
			sharedDevices().map(async (s) => {
				try {
					const res = await fetch(`/api/tunnel/status?apiKeyId=${s.api_key.id}`);
					if (!res.ok) return [s.api_key.id, undefined] as const;
					const body = await res.json();
					return [s.api_key.id, (body.devices || [])[0] as DeviceStatus | undefined] as const;
				} catch {
					return [s.api_key.id, undefined] as const;
				}
			})
		);
		const next = new SvelteMap<number, DeviceStatus>();
		for (const [id, dev] of results) {
			if (dev) next.set(id, dev);
		}
		sharedDeviceStatuses = next;
	}

	async function pollPreferredDevice() {
		try {
			const res = await fetch(`/api/tunnel/status/preferred`);
			const result = await res.json();
			preferredDevice = result.device ?? null;
		} catch {
			preferredDevice = null;
		}
	}

	async function pollSjsBrowserStatus() {
		await Promise.all([
			pollOwnedSjsBrowserStatus(),
			pollSharedDeviceStatuses(),
			pollPreferredDevice()
		]);
	}

	onMount(() => {
		pollSjsBrowserStatus();
		statusPollInterval = setInterval(pollSjsBrowserStatus, 5000);
	});

	onDestroy(() => {
		if (statusPollInterval) clearInterval(statusPollInterval);
	});

	return {
		get devices() {
			return connectedDevices;
		},
		get preferredDevice() {
			return preferredDevice;
		},
		get status() {
			return sjsBrowserStatus;
		},
		getDeviceStatus,
		getSharedDeviceStatus,
		pollOwned: pollOwnedSjsBrowserStatus
	};
}

export type DeviceConnections = ReturnType<typeof deviceConnections>;
