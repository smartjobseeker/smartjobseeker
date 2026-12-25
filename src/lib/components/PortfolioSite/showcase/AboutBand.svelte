<script lang="ts">
	/** The About me: the text with the photo beside it, and the Key skills and Services boxes. */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import type { PortfolioThemeConfig } from '#lib/portfolio-themes.ts';
	import type { KeySkillLine } from '../key-skills';
	import type { Row } from '../site-lists';
	import ContactButton from './ContactButton.svelte';
	import type { ContactState } from './contact-state.svelte';
	import { iconFor } from './icons';
	import type { SectionTitle } from './sections';

	interface Props {
		profile: Row;
		config: PortfolioThemeConfig;
		title: SectionTitle;
		aboutParagraphs: string[];
		photo: string | null | undefined;
		keySkills: KeySkillLine[];
		contactFor: Row[];
		contactState: ContactState | null;
		scheme: 'light' | 'dark';
		aos: Record<string, string>;
	}

	let {
		profile,
		config,
		title,
		aboutParagraphs,
		photo,
		keySkills,
		contactFor,
		contactState,
		scheme,
		aos
	}: Props = $props();

	const aboutBoxes = $derived(
		[
			{
				label: 'Key skills:',
				items: keySkills.map((line) => ({
					key: line.key,
					description: line.text,
					icon: iconFor(line.icon)
				}))
			},
			{
				label: 'Services:',
				items: contactFor.map((r) => ({
					key: r.id,
					description: r.text,
					icon: iconFor(r.icon_name || r.fa_icon)
				}))
			}
		]
			.filter((box) => box.items.length > 0)
			// A box where only some entries have an icon keeps a gap where the
			// others' would be, so its text still starts in one column. Key skills
			// entries often wrap, so the markup keeps each icon level with the
			// first row of its text. A Key skills line names four skills and a
			// Services line a few words, so with both boxes Key skills takes the
			// wider column: at half each, most of its lines wrapped and the boxes
			// came out far apart in height.
			.map((box) => ({ ...box, iconColumn: box.items.some((item) => item.icon) }))
	);
</script>

<section class="w-full bg-(--pf-shade) transition-colors" aria-labelledby="pf-about">
	<div class="flex flex-col items-center px-5 min-[40rem]:px-10">
		<!-- Not AOS: on a phone this band's top shows under the hero, and AOS
		     keeps anything in the bottom 120px hidden until a scroll, so the
		     heading stood over empty space and the page looked finished. -->
		<div class="w-full max-w-[885px] overflow-hidden pt-16 min-[50rem]:pt-24">
			<h2
				id="pf-about"
				class="pf-display mb-8 text-[2.75rem] text-(--pf-strong) capitalize min-[50rem]:mb-12 min-[50rem]:text-[4rem]"
			>
				{title('about')}
			</h2>

			{#if aboutParagraphs.length}
				<div class="mb-16 flex gap-10 max-[50rem]:flex-col max-[50rem]:items-center">
					<div class="text-[1.0625rem]/[1.75]">
						{#if photo}
							<div
								class="float-right w-full max-w-[200px] pb-4 pl-6 max-[30rem]:hidden min-[60rem]:max-w-[280px] min-[60rem]:pl-10"
							>
								<img
									src={photo}
									alt={profile.name}
									class="w-full rounded-sm ring-1 ring-(--pf-line)"
								/>
							</div>
						{/if}
						{#each aboutParagraphs as paragraph, i (i)}
							<p class:mt-5={i > 0} class="whitespace-pre-line">{paragraph}</p>
							{#if i === 0 && photo}
								<div class="mt-5 flex justify-center min-[30rem]:hidden">
									<img
										src={photo}
										alt=""
										aria-hidden="true"
										class="w-[220px] rounded-sm ring-1 ring-(--pf-line)"
									/>
								</div>
							{/if}
						{/each}
					</div>
				</div>
			{/if}
		</div>
	</div>

	{#if keySkills.length || contactFor.length || contactState}
		<div class="flex flex-col items-center px-5 min-[40rem]:px-10">
			<div class="w-full max-w-[885px] pb-20">
				{#if keySkills.length || contactFor.length}
					<div
						{...aos}
						class={[
							'mb-16 grid w-full grid-cols-1 gap-6',
							aboutBoxes.length > 1 ? 'min-[50rem]:grid-cols-[3fr_2fr]' : 'min-[50rem]:grid-cols-2'
						]}
					>
						{#each aboutBoxes as { label, items, iconColumn } (label)}
							<div
								class="w-full overflow-hidden rounded-sm border border-(--pf-line) bg-(--pf-surface-raised) transition-colors"
							>
								<h3
									class="border-b border-(--pf-line) px-6 py-4 text-xl font-semibold text-(--pf-accent-text) [font-stretch:88%]"
								>
									{label}
								</h3>
								<ul class="space-y-4 px-6 py-5 font-semibold">
									{#each items as item (item.key)}
										<li class="flex items-start gap-3">
											{#if item.icon}
												<FontAwesomeIcon
													icon={item.icon}
													class="mt-1 w-4 shrink-0 text-(--pf-accent-text)"
												/>
											{:else if iconColumn}
												<span class="w-4 shrink-0" aria-hidden="true"></span>
											{/if}
											{item.description}
										</li>
									{/each}
								</ul>
							</div>
						{/each}
					</div>
				{/if}

				{#if contactState}
					<div {...aos} class="flex">
						<ContactButton
							state={contactState}
							intro={config.contactIntro}
							panelClass="bg-(--pf-surface)"
							{scheme}
						/>
					</div>
				{/if}
			</div>
		</div>
	{/if}
</section>
