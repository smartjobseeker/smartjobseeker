<script lang="ts">
	/*
	 * The front door of a self-hosted instance: the name, a line, and the way
	 * in. An instance someone runs for themselves has nothing to sell, so this
	 * page does not try. The hosted service replaces this directory with its
	 * own front page; anything that both need belongs in the site layout.
	 */
	import { resolve } from '$app/paths';
	import SiteSeo from '#lib/components/site/SiteSeo.svelte';
	import { track } from '#lib/tools/analytics.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<SiteSeo
	description="Find jobs that fit your profile, write the application, and keep track of every one of them."
/>

<main class="flex min-h-[70vh] flex-col items-center justify-center px-6 py-16 text-center">
	<div class="flex items-center gap-6">
		<svg
			class="h-14 w-14 text-[var(--dash-primary)]"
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
		<h1 class="site-display text-left text-3xl font-semibold sm:text-4xl">Smart Job Seeker</h1>
	</div>

	<p class="mt-10 max-w-lg text-xl leading-relaxed text-[var(--dash-text-secondary)]">
		What if you didn't have to hunt for a job,<br />
		but the jobs were hunting you?
	</p>

	<div class="mt-10 flex flex-wrap items-center justify-center gap-4">
		{#if data.registrationOpen}
			<a
				href={resolve('signup')}
				onclick={() => track('signup_cta_clicked', { from: 'frontpage' })}
				class="inline-flex items-center justify-center rounded-lg bg-[var(--dash-primary)] px-8 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[var(--dash-primary-hover)]"
			>
				Create account
			</a>
		{/if}
		<a
			href={resolve('login')}
			class="inline-flex items-center justify-center rounded-lg px-8 py-3 text-sm font-semibold transition-colors {data.registrationOpen
				? 'border border-[var(--dash-border)] text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)]'
				: 'bg-[var(--dash-primary)] text-white shadow-sm hover:bg-[var(--dash-primary-hover)]'}"
		>
			Sign in
		</a>
	</div>
</main>
