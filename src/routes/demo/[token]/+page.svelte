<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { resolve } from '$app/paths';
	let { data, form }: { data: PageData; form: ActionData } = $props();

	const failed = $derived('error' in data || !!form?.error);
	const signedInAs = $derived('signedInAs' in data ? data.signedInAs : undefined);
</script>

<svelte:head>
	<title>Demo - Smart Job Seeker</title>
</svelte:head>

<div
	class="flex min-h-dvh items-start justify-center bg-[var(--dash-bg)] px-4 pt-16 pb-12 transition-colors sm:items-center sm:px-6 sm:py-12 lg:px-8"
>
	<div class="w-full max-w-md space-y-4 text-center">
		<h2 class="mt-6 text-3xl font-extrabold text-[var(--dash-text)]">
			{#if failed}
				Something went wrong
			{:else if signedInAs !== undefined}
				Open the demo?
			{:else}
				Demo link expired
			{/if}
		</h2>
		<p class="text-[var(--dash-text-secondary)]">
			{#if failed}
				We couldn't start your demo. Please ask for a fresh link.
			{:else if signedInAs !== undefined}
				You are signed in{signedInAs ? ` as ${signedInAs}` : ''}. The demo is another account, so
				this signs you out of yours. Anyone who has the demo link can see what you type in it.
			{:else}
				This demo link is no longer active. Ask for a new one to try Smart Job Seeker.
			{/if}
		</p>
		{#if signedInAs !== undefined}
			{#if !failed}
				<form method="POST">
					<button
						type="submit"
						class="inline-flex justify-center rounded-md bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
					>
						Open the demo
					</button>
				</form>
			{/if}
			<a
				href={resolve('home')}
				class="inline-block font-medium text-[var(--dash-primary)] hover:text-[var(--dash-primary-hover)]"
			>
				Go to your own account
			</a>
		{:else}
			<a
				href={resolve('login')}
				class="inline-block font-medium text-[var(--dash-primary)] hover:text-[var(--dash-primary-hover)]"
			>
				Go to login
			</a>
		{/if}
	</div>
</div>
