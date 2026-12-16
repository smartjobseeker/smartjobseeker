<script lang="ts">
	/**
	 * One featured work's whole story, on its own page (the portfolio's
	 * `work/[work]` route), inside the site's frame (ShowcaseSite.svelte).
	 *
	 * What its card only teases: the full write-up, the outcome, the
	 * highlights, every technology and the work's own link, with the card's
	 * result line up top as the thing to remember. A project's screenshots
	 * frame the text: the cover above it, the rest after it, in its order.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faCircleCheck } from '@fortawesome/free-solid-svg-icons';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import TechTags from './TechTags.svelte';
	import type { WorkSlide } from './work-slides';

	interface Props {
		work: WorkSlide;
		/** The home page's Selected work, with the visitor's query. */
		backHref: string | null;
	}

	let { work, backHref }: Props = $props();

	const cover = $derived(work.images[0] ?? null);
	const shots = $derived(work.images.slice(1));

	const linkText = $derived(
		work.link ? work.link.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : null
	);
</script>

<header class="work-head transition-colors" aria-labelledby="pf-work-name">
	<div class="w-full max-w-[885px]">
		{#if backHref}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built by the load, query included -->
			<a href={backHref} class="work-back group">
				<FontAwesomeIcon
					icon={faArrowLeft}
					class="h-3 w-3 transition-transform group-hover:-translate-x-0.5"
				/>
				<span>Selected work</span>
			</a>
		{/if}
		<p class="work-context">
			{#if work.logo}
				<img src={work.logo} alt="" class="work-logo" />
			{/if}
			<span>{work.context}</span>
		</p>
		<h1 id="pf-work-name" class="work-name">{work.name}</h1>
		{#if work.role || work.period}
			<p class="work-sub">{[work.role, work.period].filter(Boolean).join(' · ')}</p>
		{/if}
		{#if work.result}
			<p class="work-result">{work.result}</p>
		{/if}
	</div>
</header>

<section
	class="flex w-full justify-center bg-(--pf-surface) px-5 py-16 transition-colors min-[40rem]:px-10 min-[50rem]:py-20"
>
	<div class="w-full max-w-[885px]">
		{#if cover}
			<figure class="work-cover">
				<img src={cover} alt="{work.name}, screenshot" />
			</figure>
		{/if}
		<div class="story-text">
			{#each work.story as paragraph, j (j)}
				<p>{paragraph}</p>
			{/each}
		</div>
		{#if work.outcome.length}
			<h2 class="story-heading">
				<FontAwesomeIcon icon={faCircleCheck} class="h-4 w-4 text-(--pf-accent-text)" />
				Outcome
			</h2>
			<div class="story-text">
				{#each work.outcome as paragraph, j (j)}
					<p>{paragraph}</p>
				{/each}
			</div>
		{/if}
		{#if work.points.length}
			<ul class="story-points">
				{#each work.points as point, j (j)}
					<li>{point}</li>
				{/each}
			</ul>
		{/if}
		{#if work.technologies.length}
			<div class="mt-10">
				<TechTags names={work.technologies} />
			</div>
		{/if}
		{#if shots.length}
			<div class="work-shots">
				{#each shots as shot, j (shot)}
					<figure>
						<img src={shot} alt="{work.name}, screenshot {j + 2}" loading="lazy" />
					</figure>
				{/each}
			</div>
		{/if}
		{#if work.link && linkText}
			<p class="mt-10">
				<ExternalLink
					href={work.link}
					class="text-sm font-medium text-(--pf-accent-text) underline-offset-4 hover:underline"
				>
					{linkText}
				</ExternalLink>
			</p>
		{/if}
		{#if backHref}
			<p class="mt-12 border-t border-(--pf-line) pt-8">
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built by the load, query included -->
				<a href={backHref} class="work-back group">
					<FontAwesomeIcon
						icon={faArrowLeft}
						class="h-3 w-3 transition-transform group-hover:-translate-x-0.5"
					/>
					<span>Back to selected work</span>
				</a>
			</p>
		{/if}
	</div>
</section>

<style>
	/* The CV page's header band (ShowcaseSite's .cv-head), which a child component cannot borrow. */
	.work-head {
		display: flex;
		justify-content: center;
		width: 100%;
		padding: 6rem 1.25rem 3.5rem;
		background: linear-gradient(
			90deg,
			var(--pf-hero-edge, var(--pf-surface)) 0%,
			var(--pf-surface) 55%,
			color-mix(in srgb, var(--pf-surface) 94%, var(--pf-bright)) 100%
		);
	}
	@media (min-width: 40rem) {
		.work-head {
			padding-inline: 2.5rem;
		}
	}
	@media (min-width: 50rem) {
		.work-head {
			padding-top: 7.5rem;
			padding-bottom: 4.5rem;
		}
	}
	.work-back {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 2.5rem;
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--pf-accent-text);
	}
	section .work-back {
		margin-bottom: 0;
	}
	.work-back:hover span,
	.work-back:focus-visible span {
		text-decoration: underline;
		text-underline-offset: 4px;
	}
	.work-context {
		display: flex;
		align-items: center;
		gap: 0.625rem;
		font-size: 0.8125rem;
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--pf-muted);
	}
	.work-logo {
		width: 2rem;
		height: 2rem;
		flex-shrink: 0;
		border-radius: 2px;
		object-fit: contain;
		box-shadow: 0 0 0 1px var(--pf-line);
	}
	.work-name {
		margin-top: 1.25rem;
		font-size: clamp(2.25rem, 5vw, 3.5rem);
		font-weight: 700;
		font-stretch: 80%;
		letter-spacing: -0.02em;
		line-height: 1.02;
		color: var(--pf-strong);
		text-wrap: balance;
	}
	.work-sub {
		margin-top: 1rem;
		font-size: 0.9375rem;
		color: var(--pf-muted);
	}
	.work-result {
		max-width: 60ch;
		margin-top: 1.75rem;
		padding-left: 1rem;
		border-left: 2px solid var(--pf-accent-text);
		font-size: 1.0625rem;
		font-weight: 600;
		line-height: 1.55;
		color: var(--pf-strong);
	}
	.story-text {
		max-width: 68ch;
	}
	/* Screenshots at the column's width, framed like the logo: a hairline, not a shadow. */
	.work-cover,
	.work-shots figure {
		margin: 0;
	}
	.work-cover img,
	.work-shots img {
		display: block;
		width: 100%;
		height: auto;
		border-radius: 4px;
		box-shadow: 0 0 0 1px var(--pf-line);
	}
	.work-cover {
		margin-bottom: 3rem;
	}
	.work-cover + .story-text p:first-child {
		margin-top: 0;
	}
	.work-shots {
		display: grid;
		gap: 2rem;
		margin-top: 3rem;
	}
	.story-text p {
		margin-top: 1.25rem;
		font-size: 1.0625rem;
		line-height: 1.75;
	}
	.story-text:first-child p:first-child {
		margin-top: 0;
	}
	.story-heading {
		display: flex;
		align-items: center;
		gap: 0.625rem;
		margin-top: 2.75rem;
		font-size: 1.25rem;
		font-weight: 650;
		font-stretch: 88%;
		color: var(--pf-strong);
	}
	.story-points {
		max-width: 68ch;
		margin: 1.5rem 0 0 1.25rem;
		list-style: disc;
		line-height: 1.7;
	}
	.story-points li + li {
		margin-top: 0.5rem;
	}
</style>
