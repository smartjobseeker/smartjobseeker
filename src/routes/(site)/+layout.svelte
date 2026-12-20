<script lang="ts">
	/*
	 * The public site's frame: one header and one footer around every page a
	 * visitor can read before they have an account. Before this each of those
	 * pages drew its own, so pricing had no way back to the guide and the guide
	 * offered "Back to app" to someone who had never been in it.
	 *
	 * A signed-in person reads the same pages (the app links into the guide),
	 * so the header swaps its two account buttons for one that goes back.
	 */
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import ThemeSwitcher from '#lib/components/ThemeSwitcher.svelte';
	import { SITE_LEGAL, SITE_NAV, SOURCE_REPOS } from '#lib/site/pages.ts';
	import { track } from '#lib/tools/analytics.ts';
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';

	let { children, data }: { children: Snippet; data: LayoutData } = $props();

	let signedIn = $derived(!!data.user);
	let pathname = $derived(page.url.pathname);

	// A page is its own canonical: no public page here takes a query string
	// that changes what it says.
	let canonical = $derived(data.siteOrigin ? `${data.siteOrigin}${pathname}` : null);
	// Written out, not through `asset()`: during server rendering that helper
	// answers with a path relative to the page, and a link preview needs the
	// whole URL.
	let previewImage = $derived(data.siteOrigin ? `${data.siteOrigin}/brand/link-preview.png` : null);

	const isCurrent = (path: string) => pathname === `/${path}` || pathname.startsWith(`/${path}/`);
</script>

<svelte:head>
	{#if data.siteIndexing}
		{#if canonical}<link rel="canonical" href={canonical} />{/if}
	{:else}
		<!-- This deployment is not the one search engines should list
		     (SJS_SITE_INDEXING, server/site/indexing.ts). -->
		<meta name="robots" content="noindex" />
	{/if}
	<meta property="og:site_name" content="Smart Job Seeker" />
	<meta property="og:type" content="website" />
	{#if canonical}<meta property="og:url" content={canonical} />{/if}
	{#if previewImage}
		<meta property="og:image" content={previewImage} />
		<meta property="og:image:width" content="1200" />
		<meta property="og:image:height" content="630" />
		<meta name="twitter:card" content="summary_large_image" />
	{/if}
</svelte:head>

<div
	class="site flex min-h-screen flex-col bg-[var(--dash-bg)] text-[var(--dash-text)] transition-colors"
>
	<header class="border-b border-[var(--dash-border)]">
		<div
			class="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-2 px-4 py-3 sm:flex-nowrap sm:px-6"
		>
			<a
				href={resolve('/(site)/(home)')}
				class="flex items-center gap-3 text-[var(--dash-text)]"
				aria-label="Smart Job Seeker, front page"
			>
				<svg
					class="h-7 w-7 text-[var(--dash-primary)]"
					viewBox="0 0 40 40"
					fill="none"
					aria-hidden="true"
				>
					<circle cx="16" cy="16" r="12" stroke="currentColor" stroke-width="3" />
					<line
						x1="25"
						y1="25"
						x2="36"
						y2="36"
						stroke="currentColor"
						stroke-width="4"
						stroke-linecap="round"
					/>
					<path
						d="M10 17l4 4 8-8"
						stroke="currentColor"
						stroke-width="3"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>
				<!-- Set as the app's own header sets it, so the name looks the same
				     before and after signing in. -->
				<span class="font-semibold tracking-wide whitespace-nowrap uppercase">
					Smart Job Seeker
				</span>
			</a>

			<!-- On a phone the links take their own row under the logo and buttons,
			     so nothing hides behind a menu that needs a tap to find. -->
			<nav class="order-last w-full sm:order-none sm:w-auto" aria-label="Site">
				<ul class="-mx-2 flex items-center gap-1 text-sm">
					{#each SITE_NAV as link (link.path)}
						<li>
							<a
								href={resolve(link.path)}
								aria-current={isCurrent(link.path) ? 'page' : undefined}
								class="block rounded-md px-2 py-1.5 transition-colors {isCurrent(link.path)
									? 'font-medium text-[var(--dash-text)]'
									: 'text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]'}"
							>
								{link.label}
							</a>
						</li>
					{/each}
				</ul>
			</nav>

			<div class="ml-auto flex items-center gap-2">
				<ThemeSwitcher variant="icon" />
				{#if signedIn}
					<a
						href={resolve('home')}
						class="rounded-md bg-[var(--dash-primary)] px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
					>
						Open the app
					</a>
				{:else}
					<a
						href={resolve('login')}
						class="rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg-hover)]"
					>
						Sign in
					</a>
					{#if data.registrationOpen}
						<a
							href={resolve('signup')}
							onclick={() => track('signup_cta_clicked', { from: 'header' })}
							class="rounded-md bg-[var(--dash-primary)] px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
						>
							Create account
						</a>
					{/if}
				{/if}
			</div>
		</div>
	</header>

	<div class="flex-1">
		{@render children()}
	</div>

	<!-- The legal links sit on every public page: our own statistics run here
	     without a banner, and the rule that allows that is telling people where
	     to read about it. -->
	<footer class="border-t border-[var(--dash-border)]">
		<div
			class="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-[var(--dash-text-secondary)] sm:flex-row sm:items-baseline sm:justify-between sm:px-6"
		>
			<ul class="flex flex-wrap gap-x-6 gap-y-2">
				{#each SITE_NAV as link (link.path)}
					<li>
						<a class="hover:text-[var(--dash-text)]" href={resolve(link.path)}>{link.label}</a>
					</li>
				{/each}
				<li>
					<a
						class="hover:text-[var(--dash-text)]"
						href={resolve('/(site)/guide/[slug]', { slug: 'your-data' })}
					>
						Your data
					</a>
				</li>
				{#each SITE_LEGAL as link (link.path)}
					<li>
						<a class="hover:text-[var(--dash-text)]" href={resolve(link.path)}>{link.label}</a>
					</li>
				{/each}
				<li>
					<ExternalLink class="hover:text-[var(--dash-text)]" href={SOURCE_REPOS.app}>
						Source code
					</ExternalLink>
				</li>
			</ul>
			<p class="text-[var(--dash-text-muted)]">
				&copy; {new Date().getFullYear()} Smart Job Seeker
			</p>
		</div>
	</footer>
</div>

<style>
	/* Headings on the public site are set in Instrument Sans, which the app
	   already ships for its portfolio themes; body text stays in the app's own
	   face, so the site and the product read as one thing. */
	.site :global(.site-display) {
		font-family: 'Instrument Sans', 'Noto Sans', sans-serif;
		letter-spacing: -0.01em;
	}
</style>
