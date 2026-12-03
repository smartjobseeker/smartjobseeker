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

	let { teaser, children }: { teaser: FeatureTeaser; children?: Snippet } = $props();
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
</section>
