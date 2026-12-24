<!--
	The numbers at the top of Overview: what is waiting on the applicant, and
	what came in. Not totals. "3240 matches" was the first tile here and never
	told anyone what to do next.
-->
<script lang="ts">
	import {
		faBookmark,
		faCalendarCheck,
		faHandPointRight,
		faStar
	} from '@fortawesome/free-solid-svg-icons';
	import StatCard from './StatCard.svelte';

	interface Stats {
		needsAction: number;
		upcomingInterviews: number;
		freshStrong: number;
		strongThreshold: number;
		freshDays: number;
		saved: number;
	}

	let { stats }: { stats: Stats } = $props();

	const items = $derived([
		{
			label: 'Applications to Act On',
			title: 'Something to send, book, prepare or reply to, or no answer for a while',
			value: stats.needsAction,
			icon: faHandPointRight,
			href: '/applications/active?group=action',
			color: 'text-[var(--dash-primary)]',
			highlight: stats.needsAction > 0
		},
		{
			label: 'Upcoming Interviews',
			title: 'Applications with an interview booked for today or later',
			value: stats.upcomingInterviews,
			icon: faCalendarCheck,
			href: '/applications/active?group=active&phase=interviewing',
			color: 'text-green-500'
		},
		{
			label: `${stats.strongThreshold}%+ Matches This Week`,
			title: `Jobs posted in the last ${stats.freshDays} days that score ${stats.strongThreshold}% or more for you`,
			value: stats.freshStrong,
			icon: faStar,
			href: `/jobs?minScore=${stats.strongThreshold}&datePosted=${stats.freshDays}`,
			color: 'text-amber-500'
		},
		{
			label: 'Saved Jobs',
			title: 'Jobs you saved to look at again',
			value: stats.saved,
			icon: faBookmark,
			href: '/jobs?status=saved',
			color: 'text-blue-500'
		}
	]);
</script>

<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
	{#each items as item (item.label)}
		<StatCard {...item} />
	{/each}
</div>
