<!--
	What the page a signed-out visitor was trying to open does, shown beside the
	sign-in or signup form. See `#lib/feature-teasers.ts`.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faLock } from '@fortawesome/free-solid-svg-icons';
	import type { FeatureTeaser } from '#lib/feature-teasers.ts';
	import type { Snippet } from 'svelte';

	import pictureSizes from './teaser-pictures/pictures.json';

	let { teaser, children }: { teaser: FeatureTeaser; children?: Snippet } = $props();

	const themes = ['light', 'dark'] as const;
	const pictureFiles = import.meta.glob<string>('./teaser-pictures/*.webp', {
		eager: true,
		query: '?url',
		import: 'default'
	});
	const sizes: Record<string, { width: number; height: number; cut: boolean }> = pictureSizes;
	const picture = $derived(
		teaser.picture && sizes[teaser.picture.name]
			? { ...teaser.picture, ...sizes[teaser.picture.name] }
			: null
	);
</script>

<section
	class="rounded-2xl border border-[var(--dash-border)] bg-[var(--dash-card)] p-6 shadow-sm sm:p-8"
	aria-labelledby="feature-teaser-title"
>
	<p
		class="flex items-center gap-2 text-xs font-semibold tracking-wide text-[var(--dash-text-muted)] uppercase"
	>
		<FontAwesomeIcon icon={faLock} class="h-3 w-3" />
		Part of your Smart Job Seeker account
	</p>
	<h1 id="feature-teaser-title" class="mt-3 text-3xl font-bold text-[var(--dash-text)]">
		{teaser.title}
	</h1>
	<p class="mt-3 text-base leading-relaxed text-[var(--dash-text-secondary)]">{teaser.pitch}</p>

	<ul class="mt-6 space-y-3">
		{#each teaser.points as point (point)}
			<li class="flex gap-3 text-sm leading-relaxed text-[var(--dash-text)]">
				<FontAwesomeIcon
					icon={faCheck}
					class="mt-1 h-3.5 w-3.5 shrink-0 text-[var(--dash-primary)]"
				/>
				<span>{point}</span>
			</li>
		{/each}
	</ul>

	{#if children}
		<div class="mt-8">{@render children()}</div>
	{/if}

	<p class="mt-6 text-sm text-[var(--dash-text-secondary)]">
		<a
			href={resolve('/(site)/guide/[slug]', { slug: teaser.guide })}
			class="font-medium text-[var(--dash-primary)] underline-offset-4 hover:underline"
		>
			Read more in the guide
		</a>
	</p>

	{#if picture}
		<!-- From a tablet's width up: on a phone the form comes after this card,
		     and a picture would push it a screen further down. One image per
		     theme, and the stylesheet hides the other; a lazy image that is not
		     displayed is not fetched. -->
		<figure class="mt-8 hidden sm:block">
			<div class="frame" class:cut={picture.cut}>
				{#each themes as theme (theme)}
					<img
						class="theme-{theme}-only"
						src={pictureFiles[`./teaser-pictures/${picture.name}-${theme}.webp`]}
						width={picture.width}
						height={picture.height}
						alt={picture.alt}
						loading="lazy"
						decoding="async"
					/>
				{/each}
			</div>
			<figcaption class="mt-2 text-xs text-[var(--dash-text-muted)]">
				The person and the employers in this picture are invented.
			</figcaption>
		</figure>
	{/if}
</section>

<style>
	/* A screenshot of the app at a phone's width, shown at its own size. */
	.frame {
		overflow: hidden;
		max-width: 24rem;
		border: 1px solid var(--dash-border);
		border-radius: 0.75rem;
	}
	.frame img {
		display: block;
		width: 100%;
		height: auto;
	}
	:global(html.theme-dark) .theme-light-only,
	:global(html:not(.theme-dark)) .theme-dark-only {
		display: none;
	}
	/* A crop that stops in the middle of the page fades out instead of ending
	   on a hard edge. */
	.frame.cut {
		border-bottom: 0;
		border-radius: 0.75rem 0.75rem 0 0;
		mask-image: linear-gradient(to bottom, #000 calc(100% - 4rem), transparent);
	}
</style>
