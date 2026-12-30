<script lang="ts">
	// Setting up a site the user added themselves: the app opens it in their browser,
	// sees whether it asks for a sign-in and which filters it has, and saves that on
	// their own site. An import works without it, so it is offered and never asked for.
	import { onDestroy, untrack } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCircleCheck, faWandMagicSparkles } from '@fortawesome/free-solid-svg-icons';
	import Spinner from '#lib/components/Spinner.svelte';
	import { isSetUp, setupFindings, type SiteSetup } from '#lib/import-tasks/site-setup.ts';

	interface Props {
		taskId: number;
		siteName: string;
		/** The last setup, as the page was loaded. */
		initial: SiteSetup | null;
		/** Why it can't start now, such as an import that has the browser. */
		notNow?: string | null;
		/** It ended, so the site may have changed. */
		onDone: () => void;
		/** How often to ask how it stands. */
		pollMs?: number;
	}
	let { taskId, siteName, initial, notNow = null, onDone, pollMs = 2500 }: Props = $props();

	// Seeded once: the page mounts a fresh one per task, and from here on it asks.
	let setup = $state(untrack(() => initial));
	let starting = $state(false);
	let error = $state<string | null>(null);

	const working = $derived(starting || setup?.status === 'working');
	const findings = $derived(setup?.check ? setupFindings(setup.check) : []);
	const ready = $derived(!working && isSetUp(setup));
	const url = $derived(`/api/import-tasks/${taskId}/site-setup`);

	let timer: ReturnType<typeof setTimeout> | undefined;
	let gone = false;
	onDestroy(() => {
		gone = true;
		clearTimeout(timer);
	});

	function askLater() {
		clearTimeout(timer);
		if (!gone) timer = setTimeout(ask, pollMs);
	}
	async function ask() {
		try {
			const res = await fetch(url);
			if (res.ok) setup = ((await res.json()) as { setup: SiteSetup | null }).setup;
		} catch {
			// Offline for a moment: ask again.
		}
		if (gone) return;
		if (setup?.status === 'working') askLater();
		else onDone();
	}
	if (untrack(() => initial?.status) === 'working') askLater();

	async function start() {
		starting = true;
		error = null;
		try {
			const res = await fetch(url, { method: 'POST' });
			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				error = body.message || "Couldn't start the setup.";
				return;
			}
			setup = { status: 'working', message: null, check: null };
			askLater();
		} catch {
			error = "Couldn't start the setup. Check your connection.";
		} finally {
			starting = false;
		}
	}
</script>

<div class="space-y-3">
	<div aria-live="polite" class="space-y-1 text-sm text-[var(--dash-text-secondary)]">
		{#if working}
			<p>
				Looking at {siteName} in your browser. This takes about half a minute, and you can leave this
				page.
			</p>
		{:else if setup?.status === 'done'}
			{#if ready}
				<p class="flex items-center gap-2 text-base font-medium text-[var(--dash-text)]">
					<FontAwesomeIcon icon={faCircleCheck} class="h-5 w-5 text-[var(--dash-success)]" />
					Ready to import
				</p>
			{/if}
			{#each findings as finding (finding)}
				<p>{finding}</p>
			{/each}
		{:else if setup?.status === 'failed'}
			<p class="text-[var(--dash-warning)]">
				The setup didn't work: {setup.message} You can still start an import.
			</p>
		{:else}
			<p>
				We open {siteName} in your browser and see whether you have to sign in and which filters it has.
				Without it an import works too, but it finds that out as it goes.
			</p>
		{/if}
	</div>

	{#if ready}
		<button
			type="button"
			onclick={start}
			disabled={!!notNow}
			class="text-xs text-[var(--dash-text-muted)] hover:underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50"
		>
			Check the site again
		</button>
	{:else}
		<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
			<button
				type="button"
				onclick={start}
				disabled={working || !!notNow}
				class="flex items-center gap-2 rounded-lg px-4 py-2 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 {setup
					? 'border border-[var(--dash-border)] bg-[var(--dash-card)] text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)]'
					: 'bg-[var(--dash-primary)] text-white hover:bg-[var(--dash-primary-hover)]'}"
			>
				{#if working}
					<Spinner size="w-4 h-4" />
					Setting up...
				{:else}
					<FontAwesomeIcon icon={faWandMagicSparkles} class="h-4 w-4" />
					{setup ? 'Set up again' : 'Set up this site'}
				{/if}
			</button>
			{#if !working}
				<p class="text-xs text-[var(--dash-text-muted)]">
					{notNow ?? "Takes a little of your plan's usage."}
				</p>
			{/if}
		</div>
	{/if}
	{#if error}
		<p class="text-sm text-[var(--dash-error)]">{error}</p>
	{/if}
</div>
