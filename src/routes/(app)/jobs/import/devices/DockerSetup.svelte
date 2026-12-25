<script lang="ts">
	// Running sjs-browser as a Docker container, with this instance's address filled in.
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
		<p class="mb-1 text-xs font-medium text-[var(--dash-text)]">Docker Compose (recommended)</p>
		<p class="mb-2 text-xs text-[var(--dash-text-secondary)]">
			Create a <code class="rounded bg-[var(--dash-bg)] px-1"> docker-compose.yml </code> file:
		</p>
		<div
			class="overflow-x-auto rounded-lg bg-[var(--dash-bg)] p-3 font-mono text-xs text-[var(--dash-text-secondary)]"
		>
			<pre class="whitespace-pre">services:
  sjs-browser:
    image: gitaarik036/sjs-browser:latest
    restart: unless-stopped
    shm_size: "512m"
    volumes:
      - chrome_data:/data
    environment:
      SJS_SERVER_URL: "{setup.sjsBrowserUrl}"
      SJS_API_TOKEN: "your-api-key-here"
{setup.deviceComposeLines}    deploy:
      resources:
        limits:
          memory: 2G
          cpus: "2"

volumes:
  chrome_data:</pre>
		</div>
		<p class="mt-2 text-xs text-[var(--dash-text-secondary)]">
			Then run: <code class="rounded bg-[var(--dash-bg)] px-1"> docker compose up -d </code>
		</p>
	</div>

	<div>
		<p class="mb-1 text-xs font-medium text-[var(--dash-text)]">Docker Run</p>
		<div
			class="overflow-x-auto rounded-lg bg-[var(--dash-bg)] p-3 font-mono text-xs text-[var(--dash-text-secondary)]"
		>
			<pre class="whitespace-pre">docker run -d \
  --name sjs-browser \
  --restart unless-stopped \
  --shm-size 512m \
  -v sjs_chrome_data:/data \
  -e SJS_SERVER_URL="{setup.sjsBrowserUrl}" \
  -e SJS_API_TOKEN="your-api-key-here" \
{setup.deviceRunLines}  gitaarik036/sjs-browser:latest</pre>
		</div>
	</div>

	<div>
		<p class="mb-1 text-xs font-medium text-[var(--dash-text)]">TrueNAS Scale</p>
		<p class="text-xs text-[var(--dash-text-secondary)]">
			Use <strong>Custom App</strong> with image
			<code class="rounded bg-[var(--dash-bg)] px-1"> gitaarik036/sjs-browser:latest </code>. Add
			environment variables
			<code class="rounded bg-[var(--dash-bg)] px-1">SJS_SERVER_URL</code>,
			<code class="rounded bg-[var(--dash-bg)] px-1">
				SJS_API_TOKEN
			</code>{#each Object.entries(setup.deviceEnv) as [name, value] (name)}, <code
					class="rounded bg-[var(--dash-bg)] px-1"
				>
					{name}={value}
				</code>{/each}. Set shared memory to 512 MB.
		</p>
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
			<code class="rounded bg-[var(--dash-bg)] px-1"> SJS_BROWSER_CHANNEL=v0.5.27 </code>. To opt
			out entirely: set it to
			<code class="rounded bg-[var(--dash-bg)] px-1">disabled</code>. Pull a new image (<code
				class="rounded bg-[var(--dash-bg)] px-1"
			>
				docker compose pull
			</code>) every few months for Chrome and base-OS bumps.
		</p>
	</div>

	<p class="text-xs text-[var(--dash-text-secondary)]">
		You can view and control the browser directly from the dashboard during import — no extra ports
		needed.
	</p>
</div>
