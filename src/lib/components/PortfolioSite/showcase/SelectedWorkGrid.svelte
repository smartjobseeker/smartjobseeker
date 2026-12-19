<script lang="ts">
	/**
	 * Selected work as a grid of cards: every featured role and project at
	 * once, each card the same shape, and each linking to a page with its
	 * whole story (WorkStory.svelte).
	 *
	 * It replaced a carousel (2026-12-11), which showed one piece of work at a
	 * time behind arrows, and filled each slide with whatever the entry held:
	 * a role project's description and outcome cut mid-sentence, a side
	 * project's one paragraph, a role's title and bullets. A card now holds
	 * the same five things in the same order, and its two lines of text are
	 * written for it (`featured_summary`, `featured_result`; see work-slides.ts).
	 *
	 * The card's title is its one link, stretched over the card, so the whole
	 * card is a click target and a screen reader hears one link per card.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowRight } from '@fortawesome/free-solid-svg-icons';
	import { cardTitle, SLIDE_TECHNOLOGIES, type WorkSlide } from './work-slides';

	interface Props {
		slides: WorkSlide[];
		title: string;
		/** Each card's page, from its slug. */
		hrefFor: (slide: WorkSlide) => string;
		aos?: Record<string, string>;
		/** The private CV page, for a visitor who may open it: every project is there. */
		moreHref?: string | null;
	}

	let { slides, title, hrefFor, aos = {}, moreHref = null }: Props = $props();
</script>

{#if slides.length}
	<section
		class="work-band w-full bg-(--pf-surface) transition-colors"
		aria-labelledby="pf-featured"
	>
		<div class="flex justify-center px-5 py-20 min-[40rem]:px-10 min-[50rem]:py-28">
			<div class="w-full max-w-[885px]">
				<h2
					{...aos}
					id="pf-featured"
					class="pf-display pb-8 text-[2.75rem] text-(--pf-strong) capitalize min-[50rem]:pb-10 min-[50rem]:text-[4rem]"
				>
					{title}
				</h2>

				<ul class="work-grid" class:single={slides.length === 1}>
					{#each slides as s (s.key)}
						<li {...aos} class="work-card">
							<p class="card-context">
								{#if s.logo}
									<img src={s.logo} alt="" class="card-logo" loading="lazy" />
								{/if}
								<span>{s.context}</span>
							</p>
							<h3 class="card-name">
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by the caller, with the visitor's query -->
								<a href={hrefFor(s)} class="card-link">{cardTitle(s.name)}</a>
							</h3>
							{#if s.period}
								<p class="card-sub">{s.period}</p>
							{/if}
							{#if s.summary}
								<p class="card-summary">{s.summary}</p>
							{/if}
							{#if s.cardResult}
								<p class="card-result">{s.cardResult}</p>
							{/if}
							{#if s.technologies.length}
								<ul class="card-tech" aria-label="Technologies">
									{#each s.technologies.slice(0, SLIDE_TECHNOLOGIES) as name, j (j)}
										<li>{name}</li>
									{/each}
									{#if s.technologies.length > SLIDE_TECHNOLOGIES}
										<li class="more">+{s.technologies.length - SLIDE_TECHNOLOGIES}</li>
									{/if}
								</ul>
							{/if}
							<!-- What the stretched title link does, said where the eye ends; the link itself is the title. -->
							<p class="card-more" aria-hidden="true">
								<span>Read the full story</span>
								<FontAwesomeIcon icon={faArrowRight} class="card-arrow h-3 w-3" />
							</p>
						</li>
					{/each}
				</ul>

				{#if moreHref}
					<p class="pt-8 text-right">
						<!-- eslint-disable svelte/no-navigation-without-resolve -- built by the load, query included -->
						<a href={moreHref} class="all-work group">
							<span>All projects in the full CV</span>
							<FontAwesomeIcon
								icon={faArrowRight}
								class="h-3 w-3 transition-transform group-hover:translate-x-0.5"
							/>
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</p>
				{/if}
			</div>
		</div>
	</section>
{/if}

<style>
	.work-grid {
		display: grid;
		gap: 1rem;
		grid-template-columns: minmax(0, 1fr);
	}
	@media (min-width: 44rem) {
		.work-grid:not(.single) {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 1.5rem;
		}
	}
	.work-card {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		padding: 1.75rem;
		border: 1px solid var(--pf-line);
		border-radius: 2px;
		background: var(--pf-surface-raised);
		transition:
			border-color 0.2s ease,
			transform 0.2s ease;
	}
	@media (min-width: 40rem) {
		.work-card {
			padding: 2.25rem;
		}
	}
	.work-card:hover,
	.work-card:focus-within {
		border-color: var(--pf-accent-text);
	}
	.work-card:hover {
		transform: translateY(-2px);
	}
	.card-context {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		font-size: 0.875rem;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--pf-muted);
	}
	/* No frame: a logo brings its own shape, and a square ring around a
	   round one (G2i's) looked like a mistake. */
	.card-logo {
		width: 2.5rem;
		height: 2.5rem;
		flex-shrink: 0;
		object-fit: contain;
	}
	.card-name {
		margin-top: 1rem;
		font-size: 1.625rem;
		font-weight: 650;
		font-stretch: 84%;
		letter-spacing: -0.01em;
		line-height: 1.1;
		color: var(--pf-strong);
		text-wrap: balance;
	}
	/* The title's link covers the card, so the whole card opens the story. */
	.card-link::after {
		content: '';
		position: absolute;
		inset: 0;
	}
	.card-link:focus-visible {
		outline: none;
	}
	.work-card:has(.card-link:focus-visible) {
		outline: 2px solid var(--pf-accent-text);
		outline-offset: 3px;
	}
	.card-sub {
		margin-top: 0.5rem;
		font-size: 0.875rem;
		color: var(--pf-muted);
	}
	/* The summary is not clamped: it is a project's summary, written to be
	   read whole, or one sentence. */
	.card-summary {
		align-self: stretch;
		margin-top: 1.25rem;
		font-size: 1rem;
		line-height: 1.65;
	}
	.card-result {
		align-self: stretch;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		overflow: hidden;
		margin-top: 1rem;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		padding-left: 1rem;
		border-left: 2px solid var(--pf-accent-text);
		font-size: 0.9375rem;
		font-weight: 600;
		line-height: 1.55;
		color: var(--pf-strong);
	}
	/* Tags, the same as TechTags on the story pages. */
	.card-tech {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: auto;
		padding-top: 1.5rem;
		font-size: 0.8125rem;
		line-height: 1.3;
		color: var(--pf-muted);
	}
	.card-tech li {
		padding: 0.25rem 0.625rem;
		border: 1px solid var(--pf-line);
		border-radius: 999px;
		background: var(--pf-surface);
	}
	.card-tech .more {
		border-color: transparent;
		background: none;
		color: var(--pf-accent-text);
	}
	.card-more {
		display: inline-flex;
		align-items: center;
		gap: 0.625rem;
		margin-top: 1.25rem;
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--pf-accent-text);
	}
	/* With no technologies, the link line takes the bottom edge instead. */
	.card-summary + .card-more,
	.card-result + .card-more,
	.card-sub + .card-more {
		margin-top: auto;
		padding-top: 1.5rem;
	}
	.work-card:hover .card-more span {
		text-decoration: underline;
		text-underline-offset: 4px;
	}
	.work-card :global(.card-arrow) {
		transition: transform 0.2s ease;
	}
	.work-card:hover :global(.card-arrow) {
		transform: translateX(2px);
	}
	.all-work {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--pf-accent-text);
	}
	.all-work:hover span,
	.all-work:focus-visible span {
		text-decoration: underline;
		text-underline-offset: 4px;
	}
	@media (prefers-reduced-motion: reduce) {
		.work-card,
		.work-card :global(.card-arrow) {
			transition: none;
		}
		.work-card:hover {
			transform: none;
		}
	}
	@media print {
		.work-card:hover {
			transform: none;
		}
		.card-more {
			display: none;
		}
	}
</style>
