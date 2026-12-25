<script lang="ts">
	/** Education: each school or course with its dates and link. */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faBook,
		faBuilding,
		faCalendarAlt,
		faGraduationCap,
		faLink,
		faMapMarkerAlt
	} from '@fortawesome/free-solid-svg-icons';
	import { formatDateRangeVerbose } from '#lib/tools/date-utils.ts';
	import { getEducationLogoUrl } from '#lib/utils/entity-media-url.ts';
	import type { SiteLists } from '../site-lists';
	import Card from './Card.svelte';
	import type { SectionTitle } from './sections';
	import { bare, web } from './web-links';

	interface Props {
		lists: SiteLists;
		title: SectionTitle;
		aos: Record<string, string>;
	}

	let { lists, title, aos }: Props = $props();
</script>

<Card title={title('education')} icon={faGraduationCap} {aos}>
	{#each lists.educations as edu, i (edu.id)}
		{@const eduLogo = getEducationLogoUrl(edu)}
		{@const eduUrl = web(edu.url)}
		<div class="break-inside-avoid" class:mt-12={i === 0}>
			<header class="mb-6 print:mb-4">
				<div class="flex items-start justify-between">
					<div class="flex-1">
						<h3 class="pf-subhead mb-1 text-(--pf-accent-text)">
							{edu.institution}
						</h3>
						<ul class="inline-grid list-none grid-cols-2 gap-x-8 gap-y-2 p-0 text-sm">
							{#if edu.area}
								<li class="flex items-center">
									<FontAwesomeIcon icon={faBook} class="mr-1 h-3 w-3 flex-shrink-0" />
									<span>{edu.area}</span>
								</li>
							{/if}
							{#if edu.graduation_year}
								<li class="flex items-center">
									<FontAwesomeIcon icon={faGraduationCap} class="mr-1 h-3 w-3 flex-shrink-0" />
									<span>Graduated in {edu.graduation_year}</span>
								</li>
							{/if}
							{#if edu.location}
								<li class="flex items-center">
									<FontAwesomeIcon icon={faMapMarkerAlt} class="mr-1 h-3 w-3 flex-shrink-0" />
									<span>{edu.location}</span>
								</li>
							{/if}
							{#if edu.start_date || edu.end_date}
								<li class="flex items-center">
									<FontAwesomeIcon icon={faCalendarAlt} class="mr-1 h-3 w-3 flex-shrink-0" />
									<span>
										{formatDateRangeVerbose(edu.start_date, edu.end_date)}
									</span>
								</li>
							{/if}
							{#if edu.study_type}
								<li class="flex items-center">
									<FontAwesomeIcon icon={faBuilding} class="mr-1 h-3 w-3 flex-shrink-0" />
									<span>{edu.study_type}</span>
								</li>
							{/if}
							{#if eduUrl}
								<li class="flex items-center">
									<FontAwesomeIcon icon={faLink} class="mr-1 h-3 w-3 flex-shrink-0" />
									<!-- eslint-disable svelte/no-navigation-without-resolve -- a link the applicant typed into their profile -->
									<a
										href={eduUrl}
										target="_blank"
										rel="noopener"
										class="text-(--pf-accent-text) underline-offset-4 hover:underline"
									>
										{bare(eduUrl)}
									</a>
									<!-- eslint-enable svelte/no-navigation-without-resolve -->
								</li>
							{/if}
						</ul>
					</div>
					{#if eduLogo}
						<div class="ml-4 flex-shrink-0">
							<img
								src={eduLogo}
								alt="{edu.institution} logo"
								class="h-20 w-auto rounded-sm border border-(--pf-line)"
							/>
						</div>
					{/if}
				</div>
			</header>
			{#if edu.summary}
				<p class="leading-relaxed whitespace-pre-line print:text-sm">
					{edu.summary}
				</p>
			{/if}
		</div>
		{#if i < lists.educations.length - 1}
			<hr class="my-12 border-(--pf-line)" />
		{/if}
	{/each}
</Card>
