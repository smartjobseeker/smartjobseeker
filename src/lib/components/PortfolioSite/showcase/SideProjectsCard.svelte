<script lang="ts">
	/** Side Projects: those printed in full, then the others by name. */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCode, faExternalLinkAlt, faStar, faUserTie } from '@fortawesome/free-solid-svg-icons';
	import { faGithub } from '@fortawesome/free-brands-svg-icons';
	import type { PostLink } from '#lib/server/posts/public.ts';
	import { briefSideProject } from '../brief-entries';
	import ProjectPosts from '../ProjectPosts.svelte';
	import type { CareerView, Row, SiteLists } from '../site-lists';
	import BriefList from './BriefList.svelte';
	import Card from './Card.svelte';
	import InfoBoxes from './InfoBoxes.svelte';
	import type { SectionTitle } from './sections';
	import TechTags from './TechTags.svelte';
	import { projectLink, web } from './web-links';

	interface Props {
		career: CareerView;
		show: SiteLists['show'];
		title: SectionTitle;
		aos: Record<string, string>;
		/** Each shown project's posts, keyed `side_project:<id>`. */
		projectPosts: Record<string, PostLink[]>;
		blogHref: string | null;
	}

	let { career, show, title, aos, projectPosts, blogHref }: Props = $props();
</script>

<Card title={title('sideProjects')} icon={faCode} {aos}>
	{#each career.fullSideProjects as p, i (p.id)}
		{@const technologies = show(p.side_project_technologies)}
		{@const link = web(p.url) ?? web(p.repo_url)}
		<div class="break-inside-avoid" class:mt-10={i === 0}>
			<header class="mb-4">
				<h3 class="pf-subhead text-(--pf-accent-text)">{p.name}</h3>
				{#if p.project_role}
					<div class="mt-2 flex items-center text-sm">
						<FontAwesomeIcon icon={faUserTie} class="mr-2 h-3 w-3 flex-shrink-0" />
						<span>{p.project_role}</span>
					</div>
				{/if}
			</header>
			{#if p.summary}
				<p class="leading-relaxed whitespace-pre-line print:text-sm">
					{p.summary}
				</p>
			{/if}
			{#if link}
				{@const { isGithub, label } = projectLink(link)}
				<div class="mt-6 flex justify-start">
					<!-- eslint-disable svelte/no-navigation-without-resolve -- a link the applicant typed into their profile -->
					<a
						href={link}
						target="_blank"
						rel="noopener"
						class="inline-flex items-center gap-2 rounded-sm bg-(--pf-bright) px-5 py-3 text-white transition-all hover:bg-(--pf-bright)/85"
					>
						<FontAwesomeIcon icon={isGithub ? faGithub : faExternalLinkAlt} size="lg" />
						<span class="font-medium">{label}</span>
						{#if p.stars && isGithub}
							<span class="ml-2 flex items-center gap-1 border-l border-white/30 pl-2">
								<FontAwesomeIcon icon={faStar} class="text-yellow-500" />
								<span>{p.stars}</span>
							</span>
						{/if}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</div>
			{/if}
			{#if p.side_project_achievements?.length}
				<h4 class="mt-6 mb-3 text-lg font-semibold">Highlights:</h4>
				<InfoBoxes
					items={p.side_project_achievements.map((a: Row) => ({
						key: a.id,
						description: a.description
					}))}
				/>
			{/if}
			{#if technologies.length}
				<div class="mt-4">
					<TechTags names={technologies.map((t) => t.name)} />
				</div>
			{/if}
			<ProjectPosts posts={projectPosts[`side_project:${p.id}`]} {blogHref} />
		</div>
		{#if i < career.fullSideProjects.length - 1}
			<hr class="my-12 border-(--pf-line)" />
		{/if}
	{/each}
	{#if career.briefSideProjects.length}
		<div class:mt-8={career.fullSideProjects.length > 0}>
			<BriefList entries={career.briefSideProjects.map((p) => briefSideProject(p, show))} />
		</div>
	{/if}
</Card>
