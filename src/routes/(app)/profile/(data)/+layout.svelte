<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faAlignLeft,
		faBriefcase,
		faBuilding,
		faCertificate,
		faCode,
		faEye,
		faGlobe,
		faGraduationCap,
		faStickyNote,
		faUser,
		faUserFriends,
		faWrench
	} from '@fortawesome/free-solid-svg-icons';
	import TabNav from '../../components/TabNav.svelte';
	import type { LayoutData } from './$types';

	let { children, data }: { children: Snippet; data: LayoutData } = $props();

	// A dot on the sections to fill in first (profileTabAttention).
	const tabs = $derived(
		[
			{ label: 'Basic Info', href: '/profile/edit', icon: faUser },
			{ label: 'About You', href: '/profile/about', icon: faAlignLeft },
			{ label: 'Skills', href: '/profile/skills', icon: faWrench },
			{ label: 'Experience', href: '/profile/work-experience', icon: faBriefcase },
			{ label: 'Side Projects', href: '/profile/side-projects', icon: faCode },
			{ label: 'Education', href: '/profile/education', icon: faGraduationCap },
			{ label: 'Certificates', href: '/profile/certificates', icon: faCertificate },
			{ label: 'Languages', href: '/profile/languages', icon: faGlobe },
			{ label: 'References', href: '/profile/references', icon: faUserFriends },
			// These two never print, and each page says so. Until 2026-12-29 their
			// tabs were dashed and grey for it, which read as disabled; and whether
			// a section prints is no way to pick a tab, since entries on the others
			// can be kept off a CV too.
			{ label: 'Cheat Sheets', href: '/profile/cheat-sheets', icon: faStickyNote },
			{ label: 'Business', href: '/profile/business', icon: faBuilding }
		].map((tab) => ({ ...tab, attention: data.tabAttention[tab.href] }))
	);

	function isTabActive(href: string): boolean {
		return page.url.pathname.startsWith(href);
	}

	/**
	 * Which record the page below is editing, so moving to another one mounts
	 * its editor afresh.
	 *
	 * SvelteKit keeps a page when a navigation lands on the same route, and only
	 * `data` changes. The editors here seed their fields and auto-save baselines
	 * from `data` once, at mount, so going from one project straight to another
	 * (back/forward between them, a link) showed the next project's name in the
	 * header over the previous one's form. An edit typed there saved to the
	 * previous project. Worse, the browser remembered that form under the new
	 * project's history entry, and loading that entry afresh later restored the
	 * remembered dates into the right project's inputs, which then saved them.
	 */
	const recordKey = $derived(Object.values(page.params).join('/'));
</script>

<TabNav {tabs} isActive={isTabActive} inset>
	{#snippet aside()}
		<!-- One named tab, so a second click brings back the preview already
		     open instead of opening another. It follows the edits made here
		     (profile/preview). -->
		<a
			href={resolve('/(app)/profile/preview')}
			target="sjs-cv-preview"
			title="See your resume as it prints, updated as you edit"
			class="flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium whitespace-nowrap text-[var(--dash-primary)] hover:bg-[var(--dash-card)]"
		>
			<FontAwesomeIcon icon={faEye} class="h-4 w-4" />
			<span>Preview CV</span>
		</a>
	{/snippet}
	{#key recordKey}
		{@render children()}
	{/key}
</TabNav>
