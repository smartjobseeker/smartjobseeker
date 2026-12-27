<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let sending = $state(false);

	const returnTo = $derived(form && 'returnTo' in form ? form.returnTo : null);
	const formError = $derived(form && 'error' in form ? form.error : null);
</script>

<svelte:head>
	<title>Connect this computer - Smart Job Seeker</title>
</svelte:head>

<div
	class="flex min-h-dvh items-start justify-center bg-[var(--dash-bg)] px-4 pt-16 pb-12 transition-colors sm:px-6 lg:px-8"
>
	<div class="w-full max-w-xl space-y-6">
		{#if data.deviceName === null}
			<h1 class="text-2xl font-bold text-[var(--dash-text)]">This link doesn't work</h1>
			<p class="text-[var(--dash-text-secondary)]">
				Nothing was connected. Go back to the desktop app and click Sign in again. If it keeps
				happening, you can make a device key under
				<a class="underline" href={resolve('jobs/import/devices')}>My Devices</a> and paste it into the
				app.
			</p>
		{:else if returnTo}
			<h1 class="text-2xl font-bold text-[var(--dash-text)]">Back to the desktop app</h1>
			<p class="text-[var(--dash-text-secondary)]">
				Nothing happening?
				<!-- The app's own address on this computer. -->
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<a class="underline" href={returnTo}>Continue to the desktop app</a>.
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</p>
		{:else}
			<div>
				<h1 class="text-2xl font-bold text-[var(--dash-text)]">Connect this computer?</h1>
				<p class="mt-3 text-[var(--dash-text-secondary)]">
					The desktop app on this computer wants to connect to your Smart Job Seeker account ({data.email}).
					Your job imports can then run in a browser here. You can disconnect it any time under My
					Devices.
				</p>
			</div>

			<!-- Any program on the computer can open this page and say it is the app. -->
			<p
				class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-4 text-sm text-[var(--dash-text-secondary)]"
			>
				Only allow this if you just clicked
				<strong class="text-[var(--dash-text)]">Sign in</strong> in the desktop app yourself.
			</p>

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
					<span class="text-sm text-[var(--dash-text-secondary)]">Name of this device</span>
					<input
						type="text"
						name="name"
						value={data.deviceName}
						maxlength="255"
						class="mt-1 w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)]"
					/>
				</label>

				<!-- Allow comes first in the page, so Enter in the name field allows. -->
				<div class="flex flex-row-reverse gap-3">
					<button
						type="submit"
						name="decision"
						value="allow"
						disabled={sending}
						class="flex-1 rounded-md bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
					>
						Allow
					</button>
					<button
						type="submit"
						name="decision"
						value="deny"
						disabled={sending}
						class="flex-1 rounded-md border border-[var(--dash-border)] px-4 py-2 text-sm font-medium text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)] disabled:opacity-50"
					>
						Cancel
					</button>
				</div>
			</form>
		{/if}
	</div>
</div>
