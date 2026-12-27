/**
 * Whether the task's device is connected, and which others are. Asked for every fifteen
 * seconds.
 *
 * Call it while a component sets up: it owns an effect, which stops its polling when that
 * component goes.
 */
import type { PageData } from './$types';

// Desktop scraper connection status
// - preferredDevice drives the banner and the start-scrape gate (the device
//   that would be used by default; own first, then shared).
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
	/** Nobody but the device's owner is given its browser. */
	ownerOnly?: boolean;
	/** It runs the desktop app, where only its own user can open the browser. */
	desktop?: boolean;
}

export function desktopStatus(data: () => PageData, searchTask: () => PageData['searchTask']) {
	let preferredDevice = $state<PreferredDevice | null>(null);
	let connectedDeviceIds = $state<number[]>([]);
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
			const [preferredRes, profileRes, sharedResults] = await Promise.all([
				fetch(preferredUrl),
				fetch(`/api/tunnel/status`),
				Promise.all(
					sharedKeyIds.map(async (apiKeyId) => {
						try {
							const res = await fetch(`/api/tunnel/status?apiKeyId=${apiKeyId}`);
							if (!res.ok) return null;
							const body = await res.json();
							return (body.devices ?? []).length > 0 ? apiKeyId : null;
						} catch {
							return null;
						}
					})
				)
			]);
			preferredDevice = (await preferredRes.json()).device ?? null;
			const profileStatus = await profileRes.json();
			const ownIds: number[] = (profileStatus.devices ?? []).map(
				(d: { apiKeyId: number }) => d.apiKeyId
			);
			connectedDeviceIds = [...ownIds, ...sharedResults.filter((id): id is number => id !== null)];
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
			connected: connectedDeviceIds.includes(d.apiKeyId)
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
