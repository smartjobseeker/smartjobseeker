/**
 * Whether the task's device is connected, and which others are. Asked for every fifteen
 * seconds.
 *
 * Call it while a component sets up: it owns an effect, which stops its polling when that
 * component goes.
 */
import { connectedSharedDevices } from '../shared-devices.ts';
import type { PageData } from './$types';

// Desktop scraper connection status
// - preferredDevice drives the banner and the start-scrape gate (the device
//   that would be used by default, which is never a shared one).
// - connectedDeviceIds powers the per-device "connected" markers in the
//   device picker, covering both own and shared devices.
export interface PreferredDevice {
	apiKeyId: number;
	apiKeyName: string;
	connectedAt: string;
	lastHeartbeat: string;
	clientVersion: string;
	isShared: boolean;
	ownerLabel: string | null;
	/** It runs its owner's imports only. */
	ownerOnly?: boolean;
	/** It runs the desktop app, where only its own user can open the browser. */
	desktop?: boolean;
}

export function desktopStatus(data: () => PageData, searchTask: () => PageData['searchTask']) {
	let preferredDevice = $state<PreferredDevice | null>(null);
	let connectedDeviceIds = $state<number[]>([]);
	let ownerOnlyIds = $state<number[]>([]);
	let desktopStatusChecked = $state(false);
	const desktopConnected = $derived(preferredDevice !== null);

	async function checkDesktopStatus() {
		const sharedKeyIds = data()
			.apiKeyDevices.filter((d) => d.shared)
			.map((d) => d.apiKeyId);
		try {
			// When the task has a configured device, ask the API about *that*
			// device's status so the widgets reflect what will actually run —
			// not the user's auto-pick fallback.
			const preferredUrl = searchTask().sjsbrowser_api_key
				? `/api/tunnel/status/preferred?apiKeyId=${searchTask().sjsbrowser_api_key}`
				: `/api/tunnel/status/preferred`;
			const [preferredRes, profileRes, shared] = await Promise.all([
				fetch(preferredUrl),
				fetch(`/api/tunnel/status`),
				connectedSharedDevices(sharedKeyIds)
			]);
			preferredDevice = (await preferredRes.json()).device ?? null;
			const profileStatus = await profileRes.json();
			const ownIds: number[] = (profileStatus.devices ?? []).map(
				(d: { apiKeyId: number }) => d.apiKeyId
			);
			connectedDeviceIds = [...ownIds, ...shared.map((d) => d.apiKeyId)];
			ownerOnlyIds = shared.filter((d) => d.ownerOnly).map((d) => d.apiKeyId);
		} catch {
			preferredDevice = null;
			connectedDeviceIds = [];
		} finally {
			desktopStatusChecked = true;
		}
	}

	// Merge API key devices with live connection status
	const devices = $derived(
		data().apiKeyDevices.map((d) => ({
			...d,
			connected: connectedDeviceIds.includes(d.apiKeyId),
			/** Somebody else's, and it runs only their imports (SEC-077). */
			ownerOnly: ownerOnlyIds.includes(d.apiKeyId)
		}))
	);

	let desktopPollInterval: ReturnType<typeof setInterval> | null = null;

	// Poll desktop connection status unconditionally — the user wants to see
	// whether their device is online regardless of which browser-control mode
	// the task is set to, so they can switch modes informed. Tunnel-mode gating
	// happens in the consumers (start-button enable, browser-view widgets).
	// Re-runs when the configured device changes so the widget refreshes
	// immediately on a device switch instead of waiting for the next poll.
	$effect(() => {
		void searchTask().sjsbrowser_api_key;
		checkDesktopStatus();
		if (!desktopPollInterval) {
			desktopPollInterval = setInterval(checkDesktopStatus, 15000);
		}
		return () => {
			if (desktopPollInterval) {
				clearInterval(desktopPollInterval);
				desktopPollInterval = null;
			}
		};
	});

	return {
		get preferredDevice() {
			return preferredDevice;
		},
		get checked() {
			return desktopStatusChecked;
		},
		get connected() {
			return desktopConnected;
		},
		get devices() {
			return devices;
		}
	};
}
