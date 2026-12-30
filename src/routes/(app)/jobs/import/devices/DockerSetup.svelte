<script lang="ts">
	// Running sjs-browser as a Docker container, with this instance's address filled in.
	import { DEVICE_KEY_PLACEHOLDER, SJS_BROWSER_IMAGE } from '#lib/devices/docker-install.ts';
	import DockerInstallText from './DockerInstallText.svelte';
	import type { DeviceSetup } from './device-setup.svelte';

	let { setup }: { setup: DeviceSetup } = $props();
</script>

<!-- Docker instructions -->
<p>
	Run sjs-browser as a Docker container on a NAS (TrueNAS, Synology, Unraid) or any server with
	Docker.
</p>

<div class="mt-3 space-y-3">
	<div>
		<DockerInstallText {setup} deviceKey={DEVICE_KEY_PLACEHOLDER} />
	</div>

	<div>
		<p class="mb-1 text-xs font-medium text-[var(--dash-text)]">Updates</p>
		<p class="text-xs text-[var(--dash-text-secondary)]">
			{#if setup.updateCode}
				On every container restart and every six hours, sjs-browser fetches the latest signed
				release from <a
					href="https://github.com/smartjobseeker/browser/releases"
					target="_blank"
					rel="noopener"
					class="underline"
				>
					GitHub
				</a>
				and verifies its signature against a public key baked into the image. To stay on one version,
				set
				<code class="rounded bg-[var(--dash-bg)] px-1">SJS_BROWSER_CHANNEL</code> to it, as in
				<code class="rounded bg-[var(--dash-bg)] px-1">v1.0.6</code>.
			{:else}
				A new container runs the SJS code that came with its image, so a new image brings newer
				code. One that has updated itself before stays on the version it fetched last.
			{/if}
		</p>
		<p class="mt-1 text-xs text-[var(--dash-text-secondary)]">
			Chrome and its security fixes only come with a new image.
			{#if setup.dockerMethod === 'truenas'}
				TrueNAS shows an <strong>Update</strong> button on the app when there is one.
			{:else if setup.updateImage}
				The updater checks for one every night, and restarts the browser when it finds one.
			{:else if setup.dockerMethod === 'compose'}
				Every month or two, run
				<code class="rounded bg-[var(--dash-bg)] px-1">
					docker compose pull && docker compose up -d
				</code>, or tick the box above.
			{:else}
				Every month or two, run
				<code class="rounded bg-[var(--dash-bg)] px-1">
					docker pull {SJS_BROWSER_IMAGE}
				</code>, remove the container and run the command above again, or tick the box above. The
				volume keeps your sign-ins.
			{/if}
		</p>
	</div>

	<p class="text-xs text-[var(--dash-text-secondary)]">
		You can view and control the browser directly from the dashboard during import — no extra ports
		needed.
	</p>
</div>
