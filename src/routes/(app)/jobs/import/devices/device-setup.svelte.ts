/**
 * What a device needs to know to connect here: this instance's address, and the time
 * zone and languages it should report.
 *
 * Call it while a component sets up: the time zone is read once that has mounted.
 */
import { onMount } from 'svelte';
import { desktopServerFor, tunnelUrlFor } from '#lib/devices/connect-target.ts';
import type { DockerMethod } from '#lib/devices/docker-install.ts';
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

	// Which way of running the container is shown, in the steps and for a new key.
	let dockerMethod = $state<DockerMethod>('compose');
	// Whether the container fetches new SJS code itself, as the image does by default.
	let updateCode = $state(true);
	// Off until chosen: the updater gets the Docker socket, which is root on the machine.
	let updateImage = $state(false);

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
		get dockerMethod() {
			return dockerMethod;
		},
		set dockerMethod(method: DockerMethod) {
			dockerMethod = method;
		},
		get updateCode() {
			return updateCode;
		},
		set updateCode(on: boolean) {
			updateCode = on;
		},
		get updateImage() {
			return updateImage;
		},
		set updateImage(on: boolean) {
			updateImage = on;
		}
	};
}

export type DeviceSetup = ReturnType<typeof deviceSetup>;
