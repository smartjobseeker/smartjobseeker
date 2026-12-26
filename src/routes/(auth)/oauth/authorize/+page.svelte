<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import AccessChoices from '#lib/components/connected-apps/AccessChoices.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let sending = $state(false);

	const returnTo = $derived(form && 'returnTo' in form ? form.returnTo : null);
	const formError = $derived(form && 'error' in form ? form.error : null);
</script>

<svelte:head>
	<title>Connect an app - Smart Job Seeker</title>
</svelte:head>

<div
	class="flex min-h-dvh items-start justify-center bg-[var(--dash-bg)] px-4 pt-16 pb-12 transition-colors sm:px-6 lg:px-8"
>
	<div class="w-full max-w-xl space-y-6">
		{#if data.problem !== null}
			<h1 class="text-2xl font-bold text-[var(--dash-text)]">This app can't be connected</h1>
			<p class="text-[var(--dash-text-secondary)]">{data.problem}</p>
			<p class="text-[var(--dash-text-secondary)]">
				Nothing was shared. Go back to the app and try connecting again. If it keeps happening, you
				can connect with a key from
				<a class="underline" href={resolve('data/connected-apps')}>Connected Apps</a>.
			</p>
		{:else if returnTo}
			<h1 class="text-2xl font-bold text-[var(--dash-text)]">Back to {data.app.name}</h1>
			<p class="text-[var(--dash-text-secondary)]">
				You can close this page once the app has picked it up. Nothing happening?
				<!-- The app's own address, checked against what it registered. -->
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<a class="underline" href={returnTo}>Continue to {data.app.name}</a>.
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</p>
		{:else}
			<div>
				<h1 class="text-2xl font-bold text-[var(--dash-text)]">Connect {data.app.name}?</h1>
				<p class="mt-3 text-[var(--dash-text-secondary)]">
					It wants to use your Smart Job Seeker account ({data.email}). You choose below what it may
					do and see, and you can end it any time under Connected Apps.
				</p>
			</div>

			<!--
				Where the access goes, which is the one thing on this page the app
				cannot make up. Its name is whatever it calls itself.
			-->
			<div
				class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-4 text-sm text-[var(--dash-text-secondary)]"
			>
				{#if data.returnsTo.kind === 'web'}
					<p>
						Access goes to
						<strong class="break-all text-[var(--dash-text)]">{data.returnsTo.name}</strong>. Only
						allow this if that is the app you were just using.
					</p>
					{#if data.app.verifiedHost && data.app.verifiedHost !== data.returnsTo.name}
						<p class="mt-2">
							The app is published by
							<strong class="break-all text-[var(--dash-text)]">{data.app.verifiedHost}</strong>.
						</p>
					{/if}
				{:else}
					<!-- Any program can claim another's id here, a published one included. -->
					<p>
						Access goes to
						<strong class="text-[var(--dash-text)]">an app on this computer</strong>. It says it is {data
							.app.name}, but we can't check that. Only allow this if you just started connecting it
						yourself.
					</p>
				{/if}
			</div>

			{#if data.profiles.length === 0}
				<p class="text-[var(--dash-text-secondary)]">
					There is no profile to connect it to yet.
					<a class="underline" href={resolve('profile/create')}>Create your profile</a> first, then connect
					the app again.
				</p>
			{:else}
				<form
					method="POST"
					class="space-y-4"
					use:enhance={() => {
						sending = true;
						return async ({ result, update }) => {
							await update({ reset: false });
							sending = false;
							if (result.type === 'success' && typeof result.data?.returnTo === 'string') {
								window.location.href = result.data.returnTo;
							}
						};
					}}
				>
					{#if formError}
						<div class="rounded-md bg-[var(--dash-error-light)] p-4">
							<p class="text-sm text-[var(--dash-error)]">{formError}</p>
						</div>
					{/if}

					<label class="block">
						<span class="text-sm text-[var(--dash-text-secondary)]">Which profile?</span>
						<select
							name="profile_id"
							class="mt-1 w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)]"
						>
							{#each data.profiles as profile (profile.id)}
								<option value={profile.id} selected={profile.id === data.selectedProfileId}>
									{profile.name ?? `Profile ${profile.id}`}
								</option>
							{/each}
						</select>
					</label>

					<div class="space-y-4 text-[var(--dash-text)]">
						<AccessChoices />
					</div>

					<div class="flex gap-3">
						<button
							type="submit"
							name="decision"
							value="deny"
							disabled={sending}
							class="flex-1 rounded-md border border-[var(--dash-border)] px-4 py-2 text-sm font-medium text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)] disabled:opacity-50"
						>
							Cancel
						</button>
						<button
							type="submit"
							name="decision"
							value="allow"
							disabled={sending}
							class="flex-1 rounded-md bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
						>
							Allow
						</button>
					</div>
				</form>
			{/if}
		{/if}
	</div>
</div>
