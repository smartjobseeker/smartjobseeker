<script lang="ts">
	/*
	 * The desktop app, for someone deciding whether to install it. The
	 * installers used to sit only on the Devices page, behind a login, so a
	 * visitor could not see what they would be asked to run before signing up.
	 *
	 * An installer that Windows and macOS both warn about needs more than a
	 * button: this page says what the app does on the computer, and what it
	 * leaves alone.
	 */
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import DesktopDownloads from '#lib/components/devices/DesktopDownloads.svelte';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import SiteSeo from '#lib/components/site/SiteSeo.svelte';
	import { desktopServerFor, tunnelUrlFor } from '#lib/devices/connect-target.ts';
	import { SOURCE_REPOS } from '#lib/site/pages.ts';
	import { track } from '#lib/tools/analytics.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let signedIn = $derived(!!data.user);

	// The app starts on "Smart Job Seeker"; any other instance has to be picked there.
	let server = $derived(desktopServerFor(page.url.host));
</script>

<SiteSeo
	title="Download the desktop app"
	description="The Smart Job Seeker desktop app for Windows, macOS and Linux. It runs your saved job searches for you, in a browser on your own computer, signed in as you."
/>

<main class="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
	<h1 class="site-display text-3xl font-semibold sm:text-4xl">Download the desktop app</h1>
	<p class="mt-4 text-lg leading-relaxed text-[var(--dash-text-secondary)]">
		The desktop app runs your saved job searches for you, in a browser on your own computer, signed
		in as you. It sits in your tray, connects to your account, and opens Chrome when a search is
		due, so you don't have to check the job boards yourself every day.
	</p>

	<section class="mt-10" aria-label="Installers">
		<DesktopDownloads downloads={data.desktopDownloads} prominent />
	</section>

	<section class="mt-14">
		<h2 class="site-display text-xl font-semibold">After installing</h2>
		<ol
			class="mt-4 list-decimal space-y-3 pl-5 leading-relaxed text-[var(--dash-text-secondary)] marker:font-semibold marker:text-[var(--dash-text)]"
		>
			<li>
				{#if signedIn}
					You are signed in, so this step is done.
				{:else if data.registrationOpen}
					<a
						class="text-[var(--dash-primary)] underline"
						href={resolve('signup')}
						onclick={() => track('signup_cta_clicked', { from: 'download' })}
					>
						Create an account
					</a>, or
					<a class="text-[var(--dash-primary)] underline" href={resolve('login')}>sign in</a> if you have
					one. The app connects to an account, so it does nothing on its own.
				{:else}
					<a class="text-[var(--dash-primary)] underline" href={resolve('login')}>Sign in</a>. The
					app connects to an account, so it does nothing on its own.
				{/if}
			</li>
			<li>
				Open the desktop app{#if server === null}, select
					<strong class="text-[var(--dash-text)]">Custom</strong>, enter
					<code>{tunnelUrlFor(page.url.host)}</code> as the server URL{:else if server !== 'Smart Job Seeker'},
					select the <strong class="text-[var(--dash-text)]">{server}</strong> server{/if}
				and click
				<strong class="text-[var(--dash-text)]">Sign in</strong>. A page opens in your browser.
			</li>
			<li>
				Click <strong class="text-[var(--dash-text)]">Allow</strong> on that page, and the app
				connects. Your computer is then listed under
				<a class="text-[var(--dash-primary)] underline" href={resolve('jobs/import/devices')}>
					Job Import, My Devices
				</a>.
			</li>
		</ol>
	</section>

	<section class="mt-14">
		<h2 class="site-display text-xl font-semibold">What it does on your computer</h2>
		<ul
			class="mt-4 list-disc space-y-3 pl-5 leading-relaxed text-[var(--dash-text-secondary)] marker:text-[var(--dash-text-muted)]"
		>
			<li>
				It downloads its own copy of Chrome, about 175 MB, once. That copy lives in the app's own
				folder and leaves the Chrome you already use alone, with its profile, extensions and
				history.
			</li>
			<li>
				When one of your searches is due, that Chrome opens, runs the search, and closes again.
			</li>
			<li>
				You sign in to a job site yourself, in that window, and the browser remembers you. Smart Job
				Seeker never holds your passwords for those sites.
			</li>
			<li>
				When a site asks for a CAPTCHA or a login check, the app tells you and the search waits
				until you have done it.
			</li>
			<li>
				It works while your computer is on. Closing the window keeps it running in the tray;
				<strong class="text-[var(--dash-text)]">Quit</strong> in the tray menu stops it.
			</li>
			<li>
				Its code is public. You can read what runs on your machine in the
				<ExternalLink class="text-[var(--dash-primary)] underline" href={SOURCE_REPOS.desktop}>
					desktop app's repository
				</ExternalLink>.
			</li>
		</ul>
	</section>

	<section class="mt-14">
		<h2 class="site-display text-xl font-semibold">Do you need it?</h2>
		<p class="mt-4 leading-relaxed text-[var(--dash-text-secondary)]">
			Only for importing postings from job boards. Your profile, your CVs, your applications and
			your interview preparation work without a device. There are also two other ways to have one: a
			small Docker container on a NAS or home server, which stays on when your computer is off, or a
			device that someone you know shares with you.
			<a
				class="text-[var(--dash-primary)] underline"
				href={resolve('/(site)/guide/[slug]', { slug: 'devices' })}
			>
				Devices and sharing
			</a>
			in the guide covers both.
		</p>
	</section>
</main>
