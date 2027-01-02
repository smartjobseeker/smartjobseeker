<script lang="ts">
	/*
	 * Every profile of the account, not the open one alone: these are account
	 * settings, and the account is what holds the profiles.
	 */
	import type { ActionData, PageData } from './$types';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCopy,
		faEllipsis,
		faPlus,
		faRightLeft,
		faTrash
	} from '@fortawesome/free-solid-svg-icons';
	import { clickOutside } from '#lib/actions/popover.ts';
	import Spinner from '#lib/components/Spinner.svelte';
	import Card from '../../components/Card.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	/** The profile whose menu is open: one at a time. */
	let openMenu = $state<number | null>(null);
	let duplicating = $state(false);

	// A button that navigates, not a link: loading ?profile= is what switches,
	// and SvelteKit loads a link already when the mouse is over it.
	function switchTo(id: number) {
		openMenu = null;
		// Resolved, but the query makes it a plain string: see ProfileSwitcher.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(`${resolve('settings/profiles')}?profile=${id}`);
	}
</script>

<svelte:head>
	<title>Your Profiles - Smart Job Seeker</title>
</svelte:head>

<svelte:window
	onkeydown={(event) => {
		if (event.key === 'Escape') openMenu = null;
	}}
/>

<Card padding="lg">
	<p class="text-sm font-medium text-[var(--dash-text)]">Your profiles</p>
	{#if form?.error}
		<p class="mt-2 text-sm text-[var(--dash-error)]" role="alert">{form.error}</p>
	{/if}
	{#if duplicating}
		<p class="mt-2 flex items-center gap-2 text-sm text-[var(--dash-text-muted)]" role="status">
			<Spinner size="h-3 w-3" />
			Duplicating the profile…
		</p>
	{/if}
	{#if data.profiles.length > 0}
		<ul class="mt-3 space-y-3">
			{#each data.profiles as profile (profile.id)}
				<li
					class="flex items-start justify-between gap-4 rounded-lg border border-[var(--dash-border)] p-4"
				>
					<div class="min-w-0">
						<p class="text-sm font-medium break-words text-[var(--dash-text)]">
							{profile.name || 'Unnamed Profile'}
							{#if profile.id === data.selectedProfile?.id}
								<span
									class="ml-1.5 inline-block rounded-full bg-[var(--dash-primary)]/10 px-2 py-0.5 text-xs font-normal whitespace-nowrap text-[var(--dash-primary)]"
								>
									Currently selected
								</span>
							{/if}
						</p>
						{#if profile.title}
							<p class="mt-1 text-xs break-words text-[var(--dash-text-muted)]">{profile.title}</p>
						{/if}
					</div>
					<div class="flex shrink-0 items-center gap-4">
						{#if profile.slug}
							<!-- Every row of the profile, to read. It goes by the address, not by
							     the selected profile, so any number can be open side by side. An
							     editor in a new tab would switch this tab too: the selected
							     profile is one cookie for the whole browser. -->
							<a
								href={resolve('/p/[slug]/(document)/complete', { slug: profile.slug })}
								target="_blank"
								class="text-sm text-[var(--dash-primary)] hover:underline"
								aria-label="View {profile.name || 'Unnamed Profile'} in a new tab"
							>
								View
							</a>
						{/if}
						<!-- On the wrapper, button included: a click on the button while the
						     menu is open would otherwise close it and open it again. -->
						<div
							class="relative shrink-0"
							use:clickOutside={() => {
								if (openMenu === profile.id) openMenu = null;
							}}
						>
							<button
								type="button"
								onclick={() => (openMenu = openMenu === profile.id ? null : profile.id)}
								aria-label="Options for {profile.name || 'Unnamed Profile'}"
								aria-expanded={openMenu === profile.id}
								class="-m-1.5 flex h-8 w-8 items-center justify-center rounded-md text-[var(--dash-text-muted)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)]"
							>
								<FontAwesomeIcon icon={faEllipsis} class="h-4 w-4" />
							</button>
							{#if openMenu === profile.id}
								<div
									class="absolute top-full right-0 z-20 mt-2 w-52 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
								>
									{#if profile.id !== data.selectedProfile?.id}
										<button
											type="button"
											onclick={() => switchTo(profile.id)}
											class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
										>
											<FontAwesomeIcon icon={faRightLeft} class="h-3.5 w-3.5" />
											Switch to this profile
										</button>
									{/if}
									<form
										method="POST"
										action="?/duplicate"
										use:enhance={() => {
											openMenu = null;
											duplicating = true;
											return async ({ update }) => {
												await update();
												duplicating = false;
											};
										}}
									>
										<input type="hidden" name="profileId" value={profile.id} />
										<button
											type="submit"
											disabled={duplicating}
											class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-50"
										>
											<FontAwesomeIcon icon={faCopy} class="h-3.5 w-3.5" />
											Duplicate
										</button>
									</form>
									{#if data.profiles.length > 1}
										<a
											href="{resolve('data/settings')}?id={profile.id}"
											class="flex w-full items-center gap-2 px-3 py-2 text-sm text-[var(--dash-error)] transition-colors hover:bg-[var(--dash-bg)]"
											aria-label="Delete {profile.name || 'Unnamed Profile'}"
										>
											<FontAwesomeIcon icon={faTrash} class="h-3.5 w-3.5" />
											Delete…
										</a>
									{/if}
								</div>
							{/if}
						</div>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
	{#if data.profiles.length === 1}
		<p class="mt-2 text-xs text-[var(--dash-text-muted)]">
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
