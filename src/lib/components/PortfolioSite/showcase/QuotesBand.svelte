<script lang="ts">
	/** The band of quotes from the profile's references. */
	import type { PortfolioThemeConfig } from '#lib/portfolio-themes.ts';
	import type { SiteLists } from '../site-lists';
	import type { SectionTitle } from './sections';

	interface Props {
		config: PortfolioThemeConfig;
		lists: SiteLists;
		title: SectionTitle;
		aos: Record<string, string>;
	}

	let { config, lists, title, aos }: Props = $props();
</script>

<section
	class={[
		'w-full bg-(--pf-dark-band) text-(--pf-text-on-dark) transition-colors',
		config.plainQuotes && 'plain-quotes'
	]}
	aria-labelledby="pf-references"
>
	<div class="flex justify-center px-5 pt-20 pb-16 min-[40rem]:px-10 min-[50rem]:pt-28">
		<div class="w-full max-w-[885px]">
			<h2
				{...aos}
				id="pf-references"
				class="pf-display mb-6 text-[2.75rem] capitalize min-[50rem]:text-[4rem]"
			>
				{title('references')}
			</h2>
			{#each lists.references as r (r.id)}
				<div {...aos}>
					<blockquote
						class="quote border-t border-(--pf-text-on-dark)/15 py-10 min-[50rem]:grid min-[50rem]:grid-cols-[4rem_1fr] min-[50rem]:py-14"
					>
						<span class="quote-mark" aria-hidden="true">“</span>
						<div>
							<p class="text-lg/8 min-[50rem]:text-[1.375rem]/[1.6]">{r.text}</p>
							<p class="mt-6 font-semibold text-(--pf-band-accent) [font-stretch:90%]">
								{[r.author, r.author_position].filter(Boolean).join(', ')}
							</p>
						</div>
					</blockquote>
				</div>
			{/each}
		</div>
	</div>
</section>

<style>
	/*
	 * Set on the band itself: `--pf-band-accent` was worked out on the root
	 * from the on-dark colour, so it is given again rather than inherited.
	 */
	.plain-quotes {
		--pf-dark-band: var(--pf-shade);
		--pf-text-on-dark: var(--pf-text);
		--pf-band-accent: var(--pf-accent-text);
	}

	.quote-mark {
		display: block;
		height: 3.25rem;
		font-family: var(--pf-heading-font), 'Noto Sans', sans-serif;
		font-size: 5rem;
		font-weight: 700;
		line-height: 1;
		color: var(--pf-band-accent);
	}
</style>
