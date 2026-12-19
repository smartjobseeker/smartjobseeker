<script lang="ts">
	/**
	 * The shell around one role: its header and its tabs.
	 *
	 * The role's page held everything about the job in one column, which grew
	 * past what a reader scrolls through to find one part. The tabs divide it the
	 * way a role project's page is divided (see `projects/[pid]`), so both pages
	 * read the same: Details for what goes on a CV, Materials for what there is
	 * about it, Stories, and Where it shows for how it goes out. A role adds
	 * Projects, since it holds them.
	 *
	 * Routes rather than local state, so a tab is linkable, survives a reload,
	 * and loads only what it renders. `nested` for the reason the project's
	 * layout gives.
	 */
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowLeft,
		faBook,
		faBriefcase,
		faEye,
		faFolderOpen,
		faLayerGroup,
		faListCheck
	} from '@fortawesome/free-solid-svg-icons';
	import TabNav from '../../../../components/TabNav.svelte';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();

	/** Recomputed on every move between tabs: see the project layout's note on `resolve()`. */
	const basePath = $derived.by(() => {
		void page.url.pathname;
		return resolve('/(app)/profile/(data)/work-experience/[id]', { id: String(data.role.id) });
	});

	const tabs = $derived([
		{ label: 'Details', href: basePath, icon: faListCheck },
		// The counts say what is behind a tab without opening it.
		{
			label: 'Projects',
			href: `${basePath}/projects`,
			icon: faLayerGroup,
			count: data.projectCount
		},
		{
			label: 'Materials',
			href: `${basePath}/materials`,
			icon: faFolderOpen,
			count: data.linkCount
		},
		{ label: 'Stories', href: `${basePath}/stories`, icon: faBook, count: data.storyCount },
		{ label: 'Where it shows', href: `${basePath}/visibility`, icon: faEye }
	]);

	function isTabActive(href: string): boolean {
		const current = page.url.pathname;
		return href === basePath ? current === basePath : current.startsWith(href);
	}

	const pageTitle = $derived(data.role.position || data.role.name || 'Experience');
</script>

<svelte:head>
	<title>{pageTitle} - Experience - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<div class="flex items-center gap-4">
		<a
			href={resolve('/(app)/profile/(data)/work-experience')}
			class="flex items-center gap-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-4 w-4" />
			<span class="text-sm">All Work Experience</span>
		</a>
	</div>

	<div class="flex items-center gap-4">
		{#if data.logoUrl}
			<img
				src={data.logoUrl}
				alt="{data.role.name} logo"
				class="h-12 w-12 rounded-lg object-cover"
			/>
		{:else}
			<div class="flex h-12 w-12 items-center justify-center rounded-lg bg-[var(--dash-bg)]">
				<FontAwesomeIcon icon={faBriefcase} class="h-6 w-6 text-[var(--dash-primary)]" />
			</div>
		{/if}
		<div>
			<h1 class="text-2xl font-bold text-[var(--dash-text)]">Edit Work Experience</h1>
			<p class="text-[var(--dash-text-secondary)]">{data.role.name} - {data.role.position}</p>
		</div>
	</div>

	<TabNav {tabs} isActive={isTabActive} variant="nested">
		{@render children()}
	</TabNav>
</div>
