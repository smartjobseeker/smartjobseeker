<script lang="ts">
	import { enhance } from '$app/forms';
	import SiteSeo from '#lib/components/site/SiteSeo.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const field =
		'w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none';
</script>

<SiteSeo title="Report a page" description="Tell us about a page that should not be here." />

<main class="px-4 py-12 sm:px-6">
	<div class="mx-auto max-w-xl">
		<h1 class="site-display mb-4 text-3xl font-bold">Report a page</h1>
		{#if form && 'reported' in form}
			<p>Thank you. The report has been sent and will be looked at.</p>
		{:else if !data.reportedPage}
			<p>Open the page you want to report, and use the link at the bottom of it.</p>
		{:else}
			<form method="POST" use:enhance class="space-y-4">
				<p class="text-[var(--dash-text-secondary)]">
					About <span class="break-all text-[var(--dash-text)]">{data.reportedPage}</span>
				</p>
				<input type="hidden" name="page" value={data.reportedPage} />
				<label class="block">
					<span class="mb-1 block">What is wrong: spam, something illegal, a false name?</span>
					<textarea name="reason" required minlength="5" maxlength="2000" rows="4" class={field}
					></textarea>
				</label>
				<label class="block">
					<span class="mb-1 block">Your email, if you would like an answer (optional)</span>
					<input name="email" type="email" maxlength="255" class={field} />
				</label>
				<!-- Hidden from people; a bot fills it in. -->
				<input
					name="website"
					tabindex="-1"
					autocomplete="off"
					aria-hidden="true"
					class="absolute -left-[9999px] h-0 w-0 opacity-0"
				/>
				{#if form && 'error' in form}
					<p class="text-sm text-[var(--dash-error)]" role="alert">{form.error}</p>
				{/if}
				<button
					type="submit"
					class="rounded-md bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white"
				>
					Send report
				</button>
			</form>
		{/if}
	</div>
</main>
