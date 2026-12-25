<script lang="ts">
	/**
	 * The home page's header: name, title and contact button, with the picture
	 * a theme can put beside them, and the "More about me" button under it.
	 *
	 * The page fades that button as it scrolls, so its element is bound out.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faChevronDown } from '@fortawesome/free-solid-svg-icons';
	import type { HeaderArt, PortfolioThemeConfig } from '#lib/portfolio-themes.ts';
	import type { Row } from '../site-lists';
	import AgentTrace from './AgentTrace.svelte';
	import CodeMinimap from './CodeMinimap.svelte';
	import ContactButton from './ContactButton.svelte';
	import type { ContactState } from './contact-state.svelte';

	interface Props {
		profile: Row;
		config: PortfolioThemeConfig;
		headerArt: HeaderArt | null;
		contactState: ContactState | null;
		scheme: 'light' | 'dark';
		/** Whether anything follows the header, which is when the button shows. */
		hasMore: boolean;
		/** The "More about me" button's box. */
		moreInfo?: HTMLElement;
	}

	let {
		profile,
		config,
		headerArt,
		contactState,
		scheme,
		hasMore,
		moreInfo = $bindable()
	}: Props = $props();

	let afterHeader: HTMLElement | undefined = $state();

	function scrollPastHeader(e: MouseEvent) {
		afterHeader?.scrollIntoView({ behavior: 'smooth', block: 'start' });
		(e.currentTarget as HTMLElement).blur();
	}
</script>

<header class="hero transition-colors" class:with-art={!!headerArt} aria-labelledby="pf-name">
	{#if headerArt === 'trace'}
		<div class="hero-art"><AgentTrace /></div>
	{:else if headerArt === 'code'}
		<div class="hero-art"><CodeMinimap /></div>
	{/if}

	<div class="hero-body">
		<!-- Not AOS: its stylesheet hides the element from the first paint
		     until the script has loaded, so the first screen looked blank. -->
		<div class:hero-in={config.animations}>
			{#if profile.title}<p class="hero-kicker">{profile.title}</p>{/if}
			<h1 id="pf-name" class="hero-name">{profile.name}</h1>
			{#if profile.subtitle}<p class="hero-lede">{profile.subtitle}</p>{/if}
		</div>

		{#if contactState}
			<div class="hero-in-late mt-10 flex w-full" class:hero-in={config.animations}>
				<ContactButton
					state={contactState}
					intro={config.contactIntro}
					panelClass="bg-(--pf-surface-raised)"
					{scheme}
				/>
			</div>
		{/if}
	</div>

	{#if hasMore}
		<div bind:this={moreInfo} class="hero-more">
			<button
				type="button"
				class="group flex cursor-pointer items-center gap-2.5 py-2 text-[0.9375rem] font-medium text-(--pf-muted) transition-colors hover:text-(--pf-accent-text) focus-visible:text-(--pf-accent-text)"
				onclick={scrollPastHeader}
			>
				<span>More about me</span>
				<FontAwesomeIcon
					icon={faChevronDown}
					class="h-3 w-3 transition-transform group-hover:translate-y-0.5"
				/>
			</button>
		</div>
	{/if}
</header>
<div bind:this={afterHeader} class="w-full"></div>

<style>
	/* The header: text over the page on a phone, beside the code from 60rem.
	   A full screen only from 60rem: on a phone the text fills half of one. */
	.hero {
		--hero-text-left: 1.5rem;

		position: relative;
		display: flex;
		flex-direction: column;
		width: 100%;
		overflow: hidden;
		background:
			radial-gradient(
				60rem 32rem at 74% 44%,
				color-mix(in srgb, var(--pf-bright) var(--pf-hero-glow), transparent),
				transparent 70%
			),
			linear-gradient(
				90deg,
				var(--pf-hero-edge) 0%,
				var(--pf-surface) 55%,
				color-mix(in srgb, var(--pf-surface) 94%, var(--pf-bright)) 100%
			);
	}

	.hero-art {
		position: absolute;
		inset: 0 0 auto 0;
		height: 11rem;
		overflow: hidden;
		mask-image: linear-gradient(180deg, #000 35%, transparent 100%);
	}

	/* On a phone, drawn at minimap size, so both panes and the comment fit. */
	.hero-art :global(svg) {
		transform: scale(0.55);
		transform-origin: 0 0;
	}

	.hero-body {
		position: relative;
		display: flex;
		flex: 1;
		flex-direction: column;
		justify-content: center;
		padding: 5rem 1.5rem 4rem var(--hero-text-left);
	}

	.hero.with-art .hero-body {
		justify-content: flex-start;
		padding-top: 10rem;
	}

	/* The first screen fades in with CSS, from the first paint, so it never waits
	   for the page's script the way the AOS sections further down do. */
	.hero-in {
		animation: hero-in 0.35s ease-out both;
	}

	.hero-in.hero-in-late {
		animation-delay: 0.1s;
	}

	@keyframes hero-in {
		from {
			opacity: 0;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.hero-in {
			animation: none;
		}
	}

	.hero-kicker {
		margin: 0 0 0.15em 0.05em;
		font-family: var(--pf-heading-font), 'Noto Sans', sans-serif;
		font-size: clamp(1.375rem, 2.6vw, 2.5rem);
		font-weight: 500;
		font-stretch: 90%;
		line-height: 1.1;
		color: var(--pf-accent-text);
	}

	.hero-name {
		font-size: clamp(4rem, 9.5vw, 9.5rem);
		font-weight: 700;
		font-stretch: 78%;
		letter-spacing: -0.025em;
		line-height: 0.9;
		color: var(--pf-strong);
	}

	.hero-lede {
		max-width: 42ch;
		text-wrap: pretty;
		margin-top: 1.5rem;
		font-size: clamp(1.125rem, 1.5vw, 1.375rem);
		line-height: 1.45;
		color: var(--pf-muted);
	}

	/* Only from 60rem: on a phone the next section already shows below. */
	.hero-more {
		display: none;
		position: absolute;
		bottom: 1.5rem;
		left: var(--hero-text-left);
	}

	@media (min-width: 60rem) {
		.hero {
			--hero-text-left: max(3rem, 8vw);
			min-height: 100svh;
		}

		.hero-body {
			padding-bottom: 7rem;
		}

		.hero-more {
			display: block;
		}

		.hero.with-art {
			--hero-text-left: 48%;
		}

		.hero-art {
			inset: 0 auto 0 0;
			width: 46%;
			height: auto;
			mask-image: linear-gradient(90deg, #000 62%, transparent 100%);
		}

		.hero-art :global(svg) {
			transform: none;
		}

		.hero.with-art .hero-body {
			justify-content: center;
			padding-top: 5rem;
		}
	}
</style>
