/**
 * What a device needs to know to connect here: this instance's address, and the time
 * zone and languages it should report.
 *
 * Call it while a component sets up: the time zone is read once that has mounted.
 */
import { onMount } from 'svelte';
import { desktopServerFor, tunnelUrlFor } from '#lib/devices/connect-target.ts';
import { deviceLanguages, deviceLocaleEnv, deviceTimeZone } from '#lib/sjs-browser-locale.ts';

export function deviceSetup() {
	// What the device is told to reach this instance with (connect-target.ts).
	const host = () => (typeof window !== 'undefined' ? window.location.host : null);
	const sjsBrowserUrl = $derived(tunnelUrlFor(host()));
	const desktopServer = $derived(desktopServerFor(host()));

	// Where the device's browser says it is: the time zone and languages of the
	// browser this page runs in, read once it is mounted, so a device does not
	// report a container's UTC and en-US (sjs-browser-locale.ts). Only values of
	// a time zone's or a language tag's shape get through, so they need no
	// quoting beyond the commands' own.
	let deviceEnv = $state<Record<string, string>>({});
	const deviceRunLines = $derived(
		Object.entries(deviceEnv)
			.map(([name, value]) => `  -e ${name}="${value}" \\\n`)
			.join('')
	);
	const deviceComposeLines = $derived(
		Object.entries(deviceEnv)
			.map(([name, value]) => `      ${name}: "${value}"\n`)
			.join('')
	);

	onMount(() => {
		deviceEnv = deviceLocaleEnv({
			timezone: deviceTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone),
			languages: deviceLanguages(navigator.languages)
		});
	});

	return {
		get sjsBrowserUrl() {
			return sjsBrowserUrl;
		},
		get desktopServer() {
			return desktopServer;
		},
		get deviceEnv() {
			return deviceEnv;
		},
		get deviceRunLines() {
			return deviceRunLines;
		},
		get deviceComposeLines() {
			return deviceComposeLines;
		}
	};
}

export type DeviceSetup = ReturnType<typeof deviceSetup>;
