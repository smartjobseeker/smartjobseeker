<script lang="ts">
	/**
	 * The frame around the portfolio's blog pages: the theme's colours and
	 * fonts, a header naming whose blog it is, and the way back to the site.
	 *
	 * Both portfolio layouts dress their blog with this one frame. The showcase
	 * palette (`paletteStyle`) carries every theme's colours, filled from the
	 * layout's defaults where a theme names none, so a `basic` theme gets a
	 * sensible frame too, with its accent as the link colour. See
	 * planning/BLOG.md in sjs-ops.
	 */
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { paletteStyle, themeLayout, type PortfolioTheme } from '#lib/portfolio-themes.ts';
	import { assetUrl, templateColour, templateFont } from '#lib/presentation-templates.ts';
	import SiteRootMeta from './SiteRootMeta.svelte';

	interface Props {
		theme: PortfolioTheme;
		slug: string;
		/** A share link's token, kept on every link so the next page opens too. */
		token: string | null;
		identity: { name: string | null; title: string | null; photoUrl: string | null };
		children: Snippet;
	}

	let { theme, slug, token, identity, children }: Props = $props();

	const config = $derived(theme.config);
	const scheme = $derived(config.colorScheme ?? 'auto');
	const headingFont = $derived(templateFont(config.fonts?.heading, 'Noto Sans'));
	const bodyFont = $derived(templateFont(config.fonts?.body, 'Noto Sans'));
	// A basic theme's one colour is its accent; the showcase has a palette.
	const accent = $derived(
		themeLayout(config) === 'basic' ? templateColour(config.accent, null) : null
	);
	const query = $derived(token ? `?t=${encodeURIComponent(token)}` : '');
	const siteHref = $derived(resolve('/p/[slug]/portfolio', { slug }) + query);
	const blogHref = $derived(resolve('/p/[slug]/portfolio/blog', { slug }) + query);
	const feedHref = $derived(resolve('/p/[slug]/portfolio/blog/rss.xml', { slug }));
</script>

<SiteRootMeta siteUrl={config.siteUrl} {slug} />
<svelte:head>
	{#if config.assets?.favicon}
		<link rel="icon" href={assetUrl(config.assets.favicon)} />
	{/if}
	<link
		rel="alternate"
		type="application/rss+xml"
		title={identity.name ? `${identity.name}: blog` : 'Blog'}
		href={feedHref}
	/>
</svelte:head>

<div
	class="blog"
	data-scheme={scheme}
	style={paletteStyle(config)}
	style:--pf-heading-font={headingFont}
	style:--pf-body-font={bodyFont}
	style:--blog-accent={accent}
>
	<header class="blog-header">
		<div class="blog-width flex items-center gap-3 py-5">
			{#if identity.photoUrl}
				<img src={identity.photoUrl} alt="" class="h-10 w-10 rounded-full object-cover" />
			{/if}
			<div class="min-w-0">
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, plus the visitor's share token -->
				<a href={siteHref} class="blog-name">{identity.name || 'Portfolio'}</a>
				{#if identity.title}
					<p class="blog-muted text-sm">{identity.title}</p>
				{/if}
			</div>
			<nav class="ml-auto flex gap-4 text-sm">
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, plus the visitor's share token -->
				<a href={blogHref} class="blog-link">Blog</a>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, plus the visitor's share token -->
				<a href={siteHref} class="blog-link">Portfolio</a>
			</nav>
		</div>
	</header>

	<main class="blog-width py-10">
		{@render children()}
	</main>

	<footer class="blog-footer">
		<div class="blog-width flex items-center gap-4 py-6 text-sm">
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above, plus the visitor's share token -->
			<a href={siteHref} class="blog-link">← {identity.name || 'Portfolio'}</a>
			<a href={feedHref} class="blog-link ml-auto">RSS</a>
		</div>
	</footer>
</div>

<style>
	/* The palette arrives as --pf-light-* and --pf-dark-*; pick one set, as the showcase does. */
	.blog {
		--pf-text: var(--pf-light-text);
		--pf-highlight: var(--pf-light-highlight);
		--pf-shade: var(--pf-light-shade);
		--pf-line: var(--pf-light-line);
		--pf-surface: var(--pf-light-surface);
		--pf-bright: var(--pf-light-bright);
		--pf-bright-hover: var(--pf-light-bright-hover);
		--pf-accent-text: var(--blog-accent, var(--pf-bright));
		color-scheme: light;
	}
	.blog[data-scheme='dark'] {
		--pf-text: var(--pf-dark-text);
		--pf-highlight: var(--pf-dark-highlight);
		--pf-shade: var(--pf-dark-shade);
		--pf-line: var(--pf-dark-line);
		--pf-surface: var(--pf-dark-surface);
		--pf-bright: var(--pf-dark-bright);
		--pf-bright-hover: var(--pf-dark-bright-hover);
		--pf-accent-text: var(--blog-accent, var(--pf-bright-hover));
		color-scheme: dark;
	}
	@media (prefers-color-scheme: dark) {
		.blog[data-scheme='auto'] {
			--pf-text: var(--pf-dark-text);
			--pf-highlight: var(--pf-dark-highlight);
			--pf-shade: var(--pf-dark-shade);
			--pf-line: var(--pf-dark-line);
			--pf-surface: var(--pf-dark-surface);
			--pf-bright: var(--pf-dark-bright);
			--pf-bright-hover: var(--pf-dark-bright-hover);
			--pf-accent-text: var(--blog-accent, var(--pf-bright-hover));
			color-scheme: dark;
		}
	}
	.blog {
		--pf-muted: color-mix(in srgb, var(--pf-text) 72%, var(--pf-surface));
		min-height: 100vh;
		background: var(--pf-shade);
		color: var(--pf-text);
		font-family: var(--pf-body-font), 'Noto Sans', sans-serif;
		display: flex;
		flex-direction: column;
	}
	.blog main {
		flex: 1;
	}
	.blog-width {
		max-width: 46rem;
		margin: 0 auto;
		padding-left: 1.25rem;
		padding-right: 1.25rem;
		width: 100%;
	}
	.blog-header,
	.blog-footer {
		background: var(--pf-surface);
		border-color: var(--pf-line);
	}
	.blog-header {
		border-bottom: 1px solid var(--pf-line);
	}
	.blog-footer {
		border-top: 1px solid var(--pf-line);
	}
	.blog-name {
		font-family: var(--pf-heading-font), 'Noto Sans', sans-serif;
		font-weight: 650;
		font-size: 1.125rem;
		color: var(--pf-highlight);
	}
	.blog-muted {
		color: var(--pf-muted);
	}
	.blog-link {
		color: var(--pf-accent-text);
	}
	.blog-link:hover {
		text-decoration: underline;
	}
	.blog :global(h1),
	.blog :global(h2),
	.blog :global(h3) {
		font-family: var(--pf-heading-font), 'Noto Sans', sans-serif;
		color: var(--pf-highlight);
	}
</style>
