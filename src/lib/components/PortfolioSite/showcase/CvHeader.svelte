<script lang="ts">
	/** The private CV page's header: a heading, where the home page has its full-height one. */
	import type { PortfolioThemeConfig } from '#lib/portfolio-themes.ts';
	import type { Row } from '../site-lists';
	import ContactButton from './ContactButton.svelte';
	import type { ContactState } from './contact-state.svelte';

	interface Props {
		profile: Row;
		config: PortfolioThemeConfig;
		contactState: ContactState | null;
		scheme: 'light' | 'dark';
	}

	let { profile, config, contactState, scheme }: Props = $props();
</script>

<header class="cv-head transition-colors" aria-labelledby="pf-name">
	<div class="w-full max-w-[885px]">
		<p class="hero-kicker">Full CV</p>
		<h1 id="pf-name" class="cv-name">{profile.name}</h1>
		{#if profile.title}<p class="hero-lede">{profile.title}</p>{/if}
		{#if contactState}
			<div class="mt-9 flex">
				<ContactButton
					state={contactState}
					intro={config.contactIntro}
					panelClass="bg-(--pf-surface-raised)"
					{scheme}
				/>
			</div>
		{/if}
	</div>
</header>

<style>
	/* The CV page's header: the hero's light, at the height of a heading. */
	.cv-head {
		display: flex;
		justify-content: center;
		width: 100%;
		padding: 7.5rem 1.25rem 4rem;
		background: linear-gradient(
			90deg,
			var(--pf-hero-edge, var(--pf-surface)) 0%,
			var(--pf-surface) 55%,
			color-mix(in srgb, var(--pf-surface) 94%, var(--pf-bright)) 100%
		);
	}

	@media (min-width: 40rem) {
		.cv-head {
			padding-inline: 2.5rem;
		}
	}

	@media (min-width: 50rem) {
		.cv-head {
			padding-top: 9rem;
			padding-bottom: 5rem;
		}
	}

	.cv-name {
		font-size: clamp(3.25rem, 7vw, 6rem);
		font-weight: 700;
		font-stretch: 78%;
		letter-spacing: -0.025em;
		line-height: 0.92;
		color: var(--pf-strong);
	}

	/* The same two as in HeroHeader: a scoped rule does not reach another component. */
	.hero-kicker {
		margin: 0 0 0.15em 0.05em;
		font-family: var(--pf-heading-font), 'Noto Sans', sans-serif;
		font-size: clamp(1.375rem, 2.6vw, 2.5rem);
		font-weight: 500;
		font-stretch: 90%;
		line-height: 1.1;
		color: var(--pf-accent-text);
	}

	.hero-lede {
		max-width: 42ch;
		text-wrap: pretty;
		margin-top: 1.5rem;
		font-size: clamp(1.125rem, 1.5vw, 1.375rem);
		line-height: 1.45;
		color: var(--pf-muted);
	}
</style>
