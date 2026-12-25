<script lang="ts">
	/** Professional Experience: the roles in full, then the older ones as a line each. */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faBuilding,
		faCalendarAlt,
		faGlobe,
		faLink,
		faMapMarkerAlt,
		faUserTie
	} from '@fortawesome/free-solid-svg-icons';
	import { formatDateRangeVerbose } from '#lib/tools/date-utils.ts';
	import { getWorkExperienceLogoUrl } from '#lib/utils/entity-media-url.ts';
	import { rolePlace } from '#lib/work-mode.ts';
	import { briefRole } from '../brief-entries';
	import { splitAchievements, type CareerView, type Row, type SiteLists } from '../site-lists';
	import BriefList from './BriefList.svelte';
	import Card from './Card.svelte';
	import { iconFor } from './icons';
	import InfoBoxes from './InfoBoxes.svelte';
	import type { SectionTitle } from './sections';
	import TechTags from './TechTags.svelte';
	import { bare, web } from './web-links';

	interface Props {
		career: CareerView;
		show: SiteLists['show'];
		title: SectionTitle;
		aos: Record<string, string>;
	}

	let { career, show, title, aos }: Props = $props();

	const achievementBoxes = (achievements: Row[]) =>
		achievements.map((a) => ({ key: a.id, description: a.description, icon: iconFor(a.fa_icon) }));
</script>

<Card title={title('work')} icon={faGlobe} {aos}>
	{#each career.fullRoles as role, i (role.id)}
		{@const achievements = show(role.work_experience_achievements, 'achievement')}
		{@const technologies = show(role.work_experience_technologies, 'technology')}
		{@const roleLogo = getWorkExperienceLogoUrl(role)}
		{@const roleSite = web(role.website)}
		{@const place = rolePlace(role)}
		<section class="break-inside-avoid" class:mt-12={i === 0}>
			<header class="mb-6 print:mb-4">
				<div class="flex items-start justify-between">
					<div class="flex-1">
						<h3 class="pf-subhead mb-2 text-(--pf-accent-text)">
							{role.name}
						</h3>
						<div
							class="grid grid-cols-1 gap-4 text-sm min-[50rem]:grid-cols-[max-content_1fr] min-[50rem]:gap-6"
						>
							<div class="space-y-2">
								{#if role.position}
									<div class="flex items-center">
										<FontAwesomeIcon icon={faUserTie} class="mr-2 h-3 w-3 flex-shrink-0" />
										<span>{role.position}</span>
									</div>
								{/if}
								{#if role.description}
									<div class="flex items-center">
										<FontAwesomeIcon icon={faBuilding} class="mr-2 h-3 w-3 flex-shrink-0" />
										<span>{role.description}</span>
									</div>
								{/if}
								{#if roleSite}
									<div class="flex items-center">
										<FontAwesomeIcon icon={faLink} class="mr-2 h-3 w-3 flex-shrink-0" />
										<!-- eslint-disable svelte/no-navigation-without-resolve -- a link the applicant typed into their profile -->
										<a
											href={roleSite}
											target="_blank"
											rel="noopener"
											class="text-(--pf-accent-text) underline-offset-4 hover:underline"
										>
											{bare(roleSite)}
										</a>
										<!-- eslint-enable svelte/no-navigation-without-resolve -->
									</div>
								{/if}
							</div>
							<div class="space-y-2">
								<div class="flex items-center">
									<FontAwesomeIcon icon={faCalendarAlt} class="mr-2 h-3 w-3 flex-shrink-0" />
									<span>
										{formatDateRangeVerbose(role.start_date, role.end_date)}
									</span>
								</div>
								{#if place}
									<div class="flex items-center">
										<FontAwesomeIcon icon={faMapMarkerAlt} class="mr-2 h-3 w-3 flex-shrink-0" />
										<span>{place}</span>
									</div>
								{/if}
							</div>
						</div>
					</div>
					{#if roleLogo}
						<div class="ml-4 flex-shrink-0">
							<img
								src={roleLogo}
								alt="{role.name} logo"
								class="h-20 w-auto rounded-sm border border-(--pf-line)"
							/>
						</div>
					{/if}
				</div>
			</header>

			<div class="space-y-4">
				{#if role.summary}
					<p class="leading-relaxed whitespace-pre-line print:text-sm">
						{role.summary}
					</p>
				{/if}
				{#if achievements.length}
					{@const split = splitAchievements(achievements, career.detail.achievementsPerRole)}
					<div>
						<h4 class="mb-3 text-lg font-semibold print:mb-2 print:text-base">Key Achievements:</h4>
						<InfoBoxes items={achievementBoxes(split.shown)} />
						{#if split.more.length}
							<details class="more-achievements group mt-4">
								<summary
									class="cursor-pointer list-none text-sm font-medium text-(--pf-accent-text) underline-offset-4 hover:underline [&::-webkit-details-marker]:hidden"
								>
									<span class="group-open:hidden">
										Show {split.more.length} more
									</span>
									<span class="hidden group-open:inline">Show fewer</span>
								</summary>
								<div class="mt-4">
									<InfoBoxes items={achievementBoxes(split.more)} />
								</div>
							</details>
						{/if}
					</div>
				{/if}
				<TechTags names={technologies.map((t) => t.name)} />
			</div>
		</section>
		{#if i < career.fullRoles.length - 1}
			<hr class="my-12 border-(--pf-line)" />
		{/if}
	{/each}
	{#if career.briefRoles.length}
		<div class:mt-12={career.fullRoles.length > 0}>
			<BriefList entries={career.briefRoles.map(briefRole)} heading="Earlier roles" />
		</div>
	{/if}
</Card>
