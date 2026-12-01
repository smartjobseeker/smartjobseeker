<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	function formatDate(value: Date | string | null): string {
		return value ? new Date(value).toLocaleString() : '';
	}
</script>

<svelte:head>
	<title>Post Reports - Admin - Smart Job Seeker</title>
</svelte:head>

<div class="mx-auto max-w-4xl space-y-6">
	<h2 class="text-xl font-bold text-[var(--dash-text)]">Post reports</h2>
	<p class="text-sm text-[var(--dash-text-secondary)]">
		Reports visitors filed against public blog posts. Taking a post down unpublishes it and shows
		its owner the reason; they can edit it and publish again. Dismissing closes the report and
		leaves the post up.
	</p>

	{#if form && 'error' in form && form.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-3">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	{#if data.reports.length === 0}
		<p class="text-sm text-[var(--dash-text-secondary)]">No open reports.</p>
	{:else}
		<ul class="space-y-4">
			{#each data.reports as report (report.id)}
				<li class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-4">
					<div class="flex flex-wrap items-baseline gap-2">
						<a
							href={resolve('/p/[slug]/portfolio/blog/[post]', {
								slug: report.profileSlug ?? String(report.profileId),
								post: report.postSlug
							})}
							target="_blank"
							rel="noopener"
							class="font-medium text-[var(--dash-primary)] underline"
						>
							{report.postTitle}
						</a>
						<span class="text-xs text-[var(--dash-text-secondary)]">
							by {report.profileName ?? `profile ${report.profileId}`} · {report.postStatus} · reported
							{formatDate(report.dateCreated)}
						</span>
					</div>
					<p class="mt-2 text-sm whitespace-pre-line text-[var(--dash-text)]">{report.reason}</p>
					{#if report.reporterEmail}
						<p class="mt-1 text-xs text-[var(--dash-text-secondary)]">
							Reporter: {report.reporterEmail}
						</p>
					{/if}
					<div class="mt-3 flex flex-wrap items-end gap-2">
						<form
							method="POST"
							action="?/unpublish"
							use:enhance
							class="flex flex-1 items-end gap-2"
						>
							<input type="hidden" name="report_id" value={report.id} />
							<label class="flex-1 text-xs text-[var(--dash-text-secondary)]">
								Reason the owner will see
								<input
									name="reason"
									required
									class="mt-1 w-full rounded-md border border-[var(--dash-border)] px-2 py-1.5 text-sm text-[var(--dash-text)]"
								/>
							</label>
							<button
								type="submit"
								class="rounded-lg bg-[var(--dash-error)] px-3 py-1.5 text-sm text-white"
							>
								Take down
							</button>
						</form>
						<form method="POST" action="?/dismiss" use:enhance>
							<input type="hidden" name="report_id" value={report.id} />
							<button
								type="submit"
								class="rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)]"
							>
								Dismiss
							</button>
						</form>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</div>
