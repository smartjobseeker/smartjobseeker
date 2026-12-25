<script lang="ts">
	/** A column of cards between two bands: the career, a card per section. */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCertificate,
		faCode,
		faCompass,
		faLanguage,
		faStar
	} from '@fortawesome/free-solid-svg-icons';
	import type { PortfolioSection } from '#lib/portfolio-themes.ts';
	import type { PostLink } from '#lib/server/posts/public.ts';
	import type { CareerView, Row, SiteLists } from '../site-lists';
	import Card from './Card.svelte';
	import EducationCard from './EducationCard.svelte';
	import { iconFor } from './icons';
	import InfoBoxes from './InfoBoxes.svelte';
	import ProjectsCard from './ProjectsCard.svelte';
	import RolesCard from './RolesCard.svelte';
	import type { SectionTitle } from './sections';
	import SideProjectsCard from './SideProjectsCard.svelte';
	import { web } from './web-links';

	interface Props {
		/** The sections of this column, in order. */
		sections: PortfolioSection[];
		profile: Row;
		lists: SiteLists;
		career: CareerView;
		title: SectionTitle;
		aos: Record<string, string>;
		/** Each shown project's posts, keyed `role_project:<id>` / `side_project:<id>`. */
		projectPosts: Record<string, PostLink[]>;
		blogHref: string | null;
	}

	let { sections, profile, lists, career, title, aos, projectPosts, blogHref }: Props = $props();

	const show = $derived(lists.show);
	const highlights = $derived(lists.highlights);
</script>

<div class="w-full bg-(--pf-shade) transition-colors print:bg-transparent">
	<div
		class="mx-auto flex max-w-[885px] flex-col gap-8 px-4 py-16 min-[40rem]:px-10 print:gap-7 print:p-0"
	>
		{#each sections as section (section)}
			{#if section === 'summary'}
				<Card title={title('summary')} icon={faCompass} {aos}>
					<p class="mb-4 leading-relaxed whitespace-pre-line">{profile.summary}</p>
				</Card>
			{:else if section === 'highlights'}
				<Card title={title('highlights')} icon={faStar} {aos}>
					<ul class="ml-1 space-y-4 print:space-y-2">
						{#each highlights as h (h.id)}
							{@const icon = iconFor(h.fa_icon || h.icon_name)}
							<li class="flex items-start">
								{#if icon}
									<FontAwesomeIcon {icon} class="mt-1 mr-3 h-4 w-4 flex-shrink-0" />
								{/if}
								<span>{h.text}</span>
							</li>
						{/each}
					</ul>
				</Card>
			{:else if section === 'skills'}
				<Card title={title('skills')} icon={faCode} {aos}>
					<InfoBoxes
						items={lists.skillCategories.map((c) => ({
							key: c.id,
							title: c.name,
							description: c.tech_skills.map((s: Row) => s.name).join(', '),
							icon: iconFor(c.fa_icon)
						}))}
					/>
				</Card>
			{:else if section === 'work'}
				<RolesCard {career} {show} {title} {aos} />
			{:else if section === 'projects'}
				<ProjectsCard {career} {show} {title} {aos} {projectPosts} {blogHref} />
			{:else if section === 'education'}
				<EducationCard {lists} {title} {aos} />
			{:else if section === 'sideProjects'}
				<SideProjectsCard {career} {show} {title} {aos} {projectPosts} {blogHref} />
			{:else if section === 'certificates'}
				<Card title={title('certificates')} icon={faCertificate} {aos}>
					<ul class="space-y-3">
						{#each lists.certificates as c (c.id)}
							{@const certUrl = web(c.url)}
							<li>
								<span class="font-semibold">
									{#if certUrl}
										<!-- eslint-disable svelte/no-navigation-without-resolve -- a link the applicant typed into their profile -->
										<a
											href={certUrl}
											target="_blank"
											rel="noopener"
											class="text-(--pf-accent-text) underline-offset-4 hover:underline"
										>
											{c.name}
										</a>
										<!-- eslint-enable svelte/no-navigation-without-resolve -->
									{:else}
										{c.name}
									{/if}
								</span>
								{#if c.issuer}<span class="text-sm"> · {c.issuer}</span>{/if}
							</li>
						{/each}
					</ul>
				</Card>
			{:else if section === 'languages'}
				<Card title={title('languages')} icon={faLanguage} {aos}>
					<ul class="grid grid-cols-2 gap-4">
						{#each lists.languages as l (l.id)}
							<li>
								<span class="font-semibold">{l.name}</span>{#if l.proficiency}: {l.proficiency}{/if}
							</li>
						{/each}
					</ul>
				</Card>
			{/if}
		{/each}
	</div>
</div>
