<script lang="ts">
	// How to connect a device, step by step. Folded away once a user no longer needs it.
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faChevronDown,
		faChevronUp,
		faDesktop,
		faServer
	} from '@fortawesome/free-solid-svg-icons';
	import { faGithub } from '@fortawesome/free-brands-svg-icons';
	import Card from '../../../components/Card.svelte';
	import DesktopDownloads from '#lib/components/devices/DesktopDownloads.svelte';
	import { DEVICE_KEY_PLACEHOLDER } from '#lib/devices/docker-install.ts';
	import DockerSetup from './DockerSetup.svelte';
	import type { DeviceSetup } from './device-setup.svelte';

	let { data, setup }: { data: PageData; setup: DeviceSetup } = $props();

	let showManualInstall = $state(false);
	// Setup-instructions panel is open by default; once a user has things wired
	// up they tend to collapse it, so persist that choice. Backed by a cookie
	// (read in +page.server.ts) so SSR renders the right state — no flash on
	// refresh. Initial value comes from the server-rendered load data.
	let setupExpanded = $state(untrack(() => data.setupExpanded));

	function toggleSetup() {
		setupExpanded = !setupExpanded;
		// 1-year cookie; lax is fine for a same-site UI preference.
		document.cookie = `devices_setup_expanded=${setupExpanded}; path=/; max-age=31536000; samesite=lax`;
	}
	let installTab = $state<'desktop' | 'docker'>('desktop');
</script>

<!-- Setup Instructions -->
<Card padding="lg">
	<button
		type="button"
		onclick={toggleSetup}
		class="
        flex w-full items-center justify-between text-left {setupExpanded ? 'mb-4' : ''}
      "
		aria-expanded={setupExpanded}
	>
		<h2 class="font-medium text-[var(--dash-text)]">Setup Instructions</h2>
		<span
			class="
          inline-block text-[var(--dash-text-muted)] transition-transform duration-200 {setupExpanded
				? 'rotate-180'
				: ''}
        "
		>
			<FontAwesomeIcon icon={faChevronDown} class="h-3.5 w-3.5" />
		</span>
	</button>
	{#if setupExpanded}
		<ol class="space-y-4 text-sm text-[var(--dash-text-secondary)]">
			<!-- Step 1: Install -->
			<li class="flex gap-3">
				<span
					class="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-[var(--dash-primary-light)] text-xs font-semibold text-[var(--dash-primary)]"
				>
					1
				</span>
				<div class="min-w-0 flex-1">
					<p class="mb-2 text-[var(--dash-text)]">Install</p>

					<!-- Install type tabs -->
					<div
						class="mb-3 flex w-fit overflow-hidden rounded-md border border-[var(--dash-border)]"
					>
						<button
							type="button"
							onclick={() => {
								installTab = 'desktop';
							}}
							class="flex items-center gap-1.5 px-3 py-1.5 text-xs transition-colors {installTab ===
							'desktop'
								? 'bg-[var(--dash-primary)] text-white'
								: 'bg-[var(--dash-bg)] text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)]'}"
						>
							<FontAwesomeIcon icon={faDesktop} class="h-3 w-3" />
							Desktop App
						</button>
						<button
							type="button"
							onclick={() => {
								installTab = 'docker';
							}}
							class="flex items-center gap-1.5 border-l border-[var(--dash-border)] px-3 py-1.5 text-xs transition-colors {installTab ===
							'docker'
								? 'bg-[var(--dash-primary)] text-white'
								: 'bg-[var(--dash-bg)] text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)]'}"
						>
							<FontAwesomeIcon icon={faServer} class="h-3 w-3" />
							Docker
						</button>
					</div>

					{#if installTab === 'desktop'}
						<!-- Desktop App instructions -->
						<DesktopDownloads downloads={data.desktopDownloads} />

						<!-- Manual install toggle -->
						<button
							type="button"
							onclick={() => {
								showManualInstall = !showManualInstall;
							}}
							class="mt-2 flex items-center gap-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
						>
							<FontAwesomeIcon
								icon={showManualInstall ? faChevronUp : faChevronDown}
								class="h-2.5 w-2.5"
							/>
							<span>Manual install from source</span>
						</button>

						{#if showManualInstall}
							<div
								class="mt-2 space-y-2 rounded-lg bg-[var(--dash-bg)] p-3 text-xs text-[var(--dash-text-secondary)]"
							>
								<p>
									Requires <a
										href="https://nodejs.org/"
										target="_blank"
										rel="noopener"
										class="text-[var(--dash-primary)] hover:underline"
									>
										Node.js 20+
									</a>
									and
									<a
										href="https://www.rust-lang.org/tools/install"
										target="_blank"
										rel="noopener"
										class="text-[var(--dash-primary)] hover:underline"
									>
										Rust
									</a>. Clone the repo and build:
								</p>
								<div
									class="space-y-0.5 rounded bg-[var(--dash-card)] p-2 font-mono text-[var(--dash-text-secondary)]"
								>
									<div>git clone https://github.com/smartjobseeker/desktop.git</div>
									<div>cd desktop</div>
									<div>npm install && npm run ui:install</div>
									<div>npm run tauri:build</div>
								</div>
								<p>
									The installer will be in <code class="rounded bg-[var(--dash-card)] px-1">
										src-tauri/target/release/bundle/
									</code>.
								</p>
							</div>
						{/if}

						<!-- Source code link -->
						<p class="mt-2 text-xs text-[var(--dash-text-secondary)]">
							<a
								href="https://github.com/smartjobseeker/desktop"
								target="_blank"
								rel="noopener"
								class="inline-flex items-center gap-1 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
							>
								<FontAwesomeIcon icon={faGithub} class="h-3 w-3" />
								<span>View on GitHub</span>
							</a>
						</p>
					{:else}
						<DockerSetup {setup} />
					{/if}
				</div>
			</li>

			<!-- Step 2: Sign in from the app, or create a device key for a container -->
			<li class="flex gap-3">
				<span
					class="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-[var(--dash-primary-light)] text-xs font-semibold text-[var(--dash-primary)]"
				>
					2
				</span>
				<div>
					{#if installTab === 'desktop'}
						<p class="text-[var(--dash-text)]">Sign in from the app</p>
						<p>
							{#if setup.desktopServer}
								Open the desktop app, select the <strong>{setup.desktopServer}</strong> server and
								click <strong>Sign in</strong>.
							{:else}
								Open the desktop app, select <strong>Custom</strong>, enter
								<code class="rounded bg-[var(--dash-bg)] px-1 text-xs">{setup.sjsBrowserUrl}</code>
								as the server URL and click <strong>Sign in</strong>.
							{/if}
						</p>
					{:else}
						<p class="text-[var(--dash-text)]">Create a device key below</p>
						<p>Each device needs its own key. The key name identifies the device.</p>
					{/if}
				</div>
			</li>

			<!-- Step 3: Connect -->
			<li class="flex gap-3">
				<span
					class="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-[var(--dash-primary-light)] text-xs font-semibold text-[var(--dash-primary)]"
				>
					3
				</span>
				<div>
					{#if installTab === 'desktop'}
						<p class="text-[var(--dash-text)]">Allow this computer</p>
						<p>
							A page opens in your browser. Click <strong>Allow</strong> there, and the app connects.
						</p>
					{:else}
						<p class="text-[var(--dash-text)]">Connect the device</p>
						<p>
							Once you create the key, the text to paste appears below with the key filled in. Or
							put the key in yourself, where it says
							<code class="rounded bg-[var(--dash-bg)] px-1 text-xs">
								{DEVICE_KEY_PLACEHOLDER}
							</code>.
						</p>
					{/if}
				</div>
			</li>

			<!-- Step 4: Start importing -->
			<li class="flex gap-3">
				<span
					class="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-[var(--dash-primary-light)] text-xs font-semibold text-[var(--dash-primary)]"
				>
					4
				</span>
				<div>
					<p class="text-[var(--dash-text)]">Start importing</p>
					<p>
						Once connected (shown above), add a search on the Import Tasks page. It runs on your
						connected device; with more than one, pick another under the task's Browser Control.
					</p>
				</div>
			</li>
		</ol>
	{/if}
</Card>
