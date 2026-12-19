<script lang="ts">
	/**
	 * The shell around one role project: where it came from, what it is called,
	 * and its tabs.
	 *
	 * The tabs are routes rather than local state, like the application detail
	 * pages — so a tab is linkable, survives a reload, and each one loads only
	 * what it renders. They are `nested`, not `inset`: the profile's own section
	 * tabs are the bar above this, and a second bar of tabs would read as more
	 * of that navigation rather than a division of this page.
	 *
	 * `@(data)` in the file name hangs this under the profile's layout rather
	 * than the role's: the role has tabs of its own, and a project inside it
	 * would otherwise show both bars.
	 */
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowLeft,
		faBook,
		faEye,
		faFolderOpen,
		faListCheck
	} from '@fortawesome/free-solid-svg-icons';
	import TabNav from '../../../../../../components/TabNav.svelte';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();

	/**
	 * Every path here is recomputed when the URL changes, and that is not
	 * ceremony.
	 *
	 * `resolve()` returns a path relative to the page being rendered (SvelteKit
	 * resolves paths relatively unless told otherwise), and this layout survives
	 * the move between its own tabs — the component is not re-rendered, so a
	 * derived that depended only on the project id would keep the hrefs computed
	 * for whichever tab was server-rendered first. They would then be relative to
	 * the wrong directory, and the back link that worked on Details would 404
	 * from Materials.
	 */
	const basePath = $derived.by(() => {
		void page.url.pathname;
		return resolve('/(app)/profile/(data)/work-experience/[id]/projects/[pid]', {
			id: String(data.experience.id),
			pid: String(data.project.id)
		});
	});
	const roleProjectsPath = $derived.by(() => {
		void page.url.pathname;
		return resolve('/(app)/profile/(data)/work-experience/[id]/projects', {
			id: String(data.experience.id)
		});
	});
	const roleName = $derived(data.experience.name || data.experience.position || 'this role');

	const tabs = $derived([
		{ label: 'Details', href: basePath, icon: faListCheck },
		{
			// The count is the pointer: a tab that says how much is behind it is one a
			// reader opens, and one that says nothing was overlooked on the very pages
			// that exist to hold the evidence. It counts everything the tab holds:
			// files and notes, related links and screenshots.
			label: data.materialCount > 0 ? `Materials (${data.materialCount})` : 'Materials',
			href: `${basePath}/sources`,
			icon: faFolderOpen
		},
		{ label: 'Stories', href: `${basePath}/stories`, icon: faBook },
		{ label: 'Where it shows', href: `${basePath}/visibility`, icon: faEye }
	]);

	function isTabActive(href: string): boolean {
		const current = page.url.pathname;
		return href === basePath ? current === basePath : current.startsWith(href);
	}
</script>

<svelte:head>
	<title>{data.project.name || 'Project'} - {roleName} - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<div>
		<!-- Back to the role's Projects tab, landing on this project's row: the
		     next thing you do there is usually open a sibling project. The row
		     carries the matching id (WorkExperienceProjects), and SvelteKit scrolls
		     to it. -->
		<a
			href="{roleProjectsPath}#project-{data.project.id}"
			class="inline-flex items-center gap-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-4 w-4" />
			<span class="text-sm">{roleName}</span>
		</a>
		<div class="mt-1 flex items-center gap-3">
			<!-- The project's own picture where it has one, as a side project's page shows. -->
			{#if data.logoUrl ?? data.images[0]?.url}
				<img
					src={data.logoUrl ?? data.images[0]?.url}
					alt="{data.project.name} {data.logoUrl ? 'logo' : 'screenshot'}"
					class="h-10 w-10 rounded-lg object-cover"
				/>
			{/if}
			<h1 class="min-w-0 truncate text-xl font-semibold text-[var(--dash-text)]">
				{data.project.name || 'Untitled project'}
			</h1>
		</div>
	</div>

	<TabNav {tabs} isActive={isTabActive} variant="nested">
		{@render children()}
	</TabNav>
</div>
