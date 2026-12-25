<script lang="ts">
	/** Projects: the roles' projects in full, then the others by name. */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faBullseye,
		faCalendarAlt,
		faCircleCheck,
		faLaptopCode,
		faUserTie
	} from '@fortawesome/free-solid-svg-icons';
	import { formatDateRangeVerbose } from '#lib/tools/date-utils.ts';
	import type { PostLink } from '#lib/server/posts/public.ts';
	import { briefRoleProject } from '../brief-entries';
	import ProjectPosts from '../ProjectPosts.svelte';
	import type { CareerView, SiteLists } from '../site-lists';
	import BriefList from './BriefList.svelte';
	import Card from './Card.svelte';
	import type { SectionTitle } from './sections';
	import TechTags from './TechTags.svelte';
	import { web } from './web-links';

	interface Props {
		career: CareerView;
		show: SiteLists['show'];
		title: SectionTitle;
		aos: Record<string, string>;
		/** Each shown project's posts, keyed `role_project:<id>`. */
		projectPosts: Record<string, PostLink[]>;
		blogHref: string | null;
	}

	let { career, show, title, aos, projectPosts, blogHref }: Props = $props();
</script>

<Card title={title('projects')} icon={faLaptopCode} {aos}>
	<div class="space-y-6">
		{#each career.fullProjects as p (p.id)}
			{@const technologies = show(p.work_experience_project_technologies)}
			{@const projectUrl = web(p.url)}
			<div
				class="role-project rounded-sm border border-(--pf-line) bg-(--pf-shade) p-5 min-[40rem]:p-7"
			>
				<div class="mb-6">
					{#if p.company}
						<div class="mb-3 flex items-center text-xs opacity-60">
							<span>{title('work')}</span>
							<span class="mx-2">›</span>
							<span>{p.company}</span>
							<span class="mx-2">›</span>
							<span class="font-medium text-(--pf-accent-text)">{p.name}</span>
						</div>
					{/if}
					<div
						class="mb-3 flex flex-col min-[40rem]:flex-row min-[40rem]:items-center min-[40rem]:justify-between"
					>
						<h3 class="pf-subhead text-[1.5rem]">
							{#if projectUrl}
								<!-- eslint-disable svelte/no-navigation-without-resolve -- a link the applicant typed into their profile -->
								<a
									href={projectUrl}
									target="_blank"
									rel="noopener"
									class="hover:text-(--pf-highlight)"
								>
									{p.name}
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							{:else}
								{p.name}
							{/if}
						</h3>
						{#if p.start_date || p.end_date}
							<div class="mt-1 flex items-center text-sm text-(--pf-muted) min-[40rem]:mt-0">
								<FontAwesomeIcon icon={faCalendarAlt} class="mr-1 h-3 w-3" />
								<span>{formatDateRangeVerbose(p.start_date, p.end_date)}</span>
							</div>
						{/if}
					</div>
					{#if p.project_role}
						<div class="flex items-center text-sm">
							<FontAwesomeIcon icon={faUserTie} class="mr-2 h-3 w-3 flex-shrink-0" />
							<span>{p.project_role}</span>
						</div>
					{/if}
				</div>

				<div class="space-y-6">
					{#if p.description}
						<div>
							<h4 class="mb-3 flex items-center text-lg font-semibold">
								<FontAwesomeIcon icon={faBullseye} class="mr-2 h-4 w-4 text-(--pf-accent-text)" />
								Project Details
							</h4>
							<p class="leading-relaxed whitespace-pre-line">{p.description}</p>
						</div>
					{/if}
					{#if p.outcome}
						<div>
							<h4 class="mb-3 flex items-center text-lg font-semibold">
								<FontAwesomeIcon icon={faCircleCheck} class="mr-2 h-4 w-4 text-emerald-500" />
								Outcome & Impact
							</h4>
							<p class="leading-relaxed whitespace-pre-line">{p.outcome}</p>
						</div>
					{/if}
					<TechTags names={technologies.map((t) => t.name)} />
				</div>
				<ProjectPosts posts={projectPosts[`role_project:${p.id}`]} {blogHref} />
			</div>
		{/each}
	</div>
	{#if career.briefProjects.length}
		<div class:mt-8={career.fullProjects.length > 0}>
			<BriefList entries={career.briefProjects.map((p) => briefRoleProject(p, show))} />
		</div>
	{/if}
</Card>
