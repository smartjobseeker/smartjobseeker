<script lang="ts">
	// Running sjs-browser as a Docker container, with this instance's address filled in.
	import { DEVICE_KEY_PLACEHOLDER } from '#lib/devices/docker-install.ts';
	import DockerInstallText from './DockerInstallText.svelte';
	import type { DeviceSetup } from './device-setup.svelte';

	let { setup }: { setup: DeviceSetup } = $props();
</script>

<!-- Docker instructions -->
<p>
	Run sjs-browser as a Docker container on a NAS (TrueNAS, Synology, Unraid) or any server with
	Docker. The container auto-updates the SJS code on its own — no Watchtower or platform-level
	auto-update needed.
</p>

<div class="mt-3 space-y-3">
	<div>
		<DockerInstallText {setup} deviceKey={DEVICE_KEY_PLACEHOLDER} />
	</div>

	<div>
		<p class="mb-1 text-xs font-medium text-[var(--dash-text)]">Updates</p>
		<p class="text-xs text-[var(--dash-text-secondary)]">
			On every container restart and every six hours, sjs-browser fetches the latest signed release
			tarball from <a
				href="https://github.com/smartjobseeker/browser/releases"
				target="_blank"
				rel="noopener"
				class="underline"
			>
				GitHub
			</a>
			and verifies its signature against a public key baked into the image. To pin a specific version:
			set
			<code class="rounded bg-[var(--dash-bg)] px-1"> SJS_BROWSER_CHANNEL=v1.0.6 </code>. To opt out
			entirely: set it to
			<code class="rounded bg-[var(--dash-bg)] px-1">disabled</code>. Chrome and the base OS only
			change with a new image, so every month or two
			{#if setup.dockerMethod === 'compose'}
				run <code class="rounded bg-[var(--dash-bg)] px-1">
					docker compose pull && docker compose up -d
				</code>.
			{:else if setup.dockerMethod === 'run'}
				run <code class="rounded bg-[var(--dash-bg)] px-1">
					docker pull gitaarik036/sjs-browser:latest
				</code>, remove the container and run the command above again. The volume keeps your
				sign-ins.
			{:else}
				update the app in TrueNAS, or save it again under Edit: it pulls the newest image then.
			{/if}
		</p>
	</div>

	<p class="text-xs text-[var(--dash-text-secondary)]">
		You can view and control the browser directly from the dashboard during import — no extra ports
		needed.
	</p>
</div>
