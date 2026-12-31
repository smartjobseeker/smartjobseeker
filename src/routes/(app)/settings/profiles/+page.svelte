<script lang="ts">
	/*
	 * Every profile of the account, not the open one alone: these are account
	 * settings, and the account is what holds the profiles.
	 */
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faPlus } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../components/Card.svelte';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head>
	<title>Your Profiles - Smart Job Seeker</title>
</svelte:head>

<Card padding="lg">
	<p class="text-sm font-medium text-[var(--dash-text)]">Your profiles</p>
	{#if data.profiles.length > 0}
		<ul class="mt-3 divide-y divide-[var(--dash-border)]">
			{#each data.profiles as profile (profile.id)}
				<li class="flex items-center justify-between gap-4 py-2.5">
					<div class="min-w-0">
						<p class="text-sm break-words text-[var(--dash-text)]">
							{profile.name || 'Unnamed Profile'}
							{#if profile.id === data.selectedProfile?.id}
								<span class="ml-1 text-xs text-[var(--dash-text-muted)]">open now</span>
							{/if}
						</p>
						{#if profile.title}
							<p class="text-xs break-words text-[var(--dash-text-muted)]">{profile.title}</p>
						{/if}
					</div>
					{#if data.profiles.length > 1}
						<a
							href="{resolve('data/settings')}?id={profile.id}"
							class="shrink-0 text-sm text-[var(--dash-error)] hover:underline"
							aria-label="Delete {profile.name || 'Unnamed Profile'}"
						>
							Delete
						</a>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
	{#if data.profiles.length === 1}
		<p class="text-xs text-[var(--dash-text-muted)]">
			You can't delete your only profile. Create another one first.
		</p>
	{/if}
	<a
		href={resolve('profile/create')}
		class="mt-3 inline-flex items-center gap-2 text-sm text-[var(--dash-primary)] hover:underline"
	>
		<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
		Create new profile
	</a>
</Card>
