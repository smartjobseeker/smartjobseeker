<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faBook,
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

	let { children }: { children: Snippet } = $props();

	const tabs = [
		{ label: 'Basic Info', href: '/profile/edit', icon: faUser },
		{ label: 'Skills', href: '/profile/skills', icon: faWrench },
		{ label: 'Experience', href: '/profile/work-experience', icon: faBriefcase },
		{ label: 'Side Projects', href: '/profile/side-projects', icon: faCode },
		{ label: 'Stories', href: '/profile/stories', icon: faBook },
		{ label: 'Cheat Sheets', href: '/profile/cheat-sheets', icon: faStickyNote },
		{ label: 'Education', href: '/profile/education', icon: faGraduationCap },
		{ label: 'Certificates', href: '/profile/certificates', icon: faCertificate },
		{ label: 'Languages', href: '/profile/languages', icon: faGlobe },
		{ label: 'References', href: '/profile/references', icon: faUserFriends },
		{ label: 'Business', href: '/profile/business', icon: faBuilding }
	];

	function isTabActive(href: string): boolean {
		return page.url.pathname.startsWith(href);
	}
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
			<span class="hidden sm:inline">Preview CV</span>
		</a>
	{/snippet}
	{@render children()}
</TabNav>
