<script lang="ts">
	// The buttons under the job's details: hide, save, and start (or open)
	// the application.
	import type { PageData } from './$types';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faEyeSlash,
		faPaperPlane,
		faStar as faStarSolid
	} from '@fortawesome/free-solid-svg-icons';
	import { faStar as faStarRegular } from '@fortawesome/free-regular-svg-icons';
	import { track } from '#lib/tools/analytics.ts';
	import { getStatusLabel } from '#lib/application-status.ts';

	let {
		jobStatus,
		isSaved,
		existingApplication
	}: {
		jobStatus: PageData['jobStatus'];
		isSaved: boolean;
		existingApplication: PageData['existingApplication'];
	} = $props();

	let isSaving = $state(false);
</script>

<!-- Action Buttons (footer) -->
<div
	class="-mx-6 mt-4 -mb-6 flex flex-wrap items-center gap-2 border-t border-[var(--dash-border)] px-6 py-4"
>
	<form
		method="POST"
		action="?/updateStatus"
		use:enhance={() => {
			return async ({ update }) => {
				await update();
			};
		}}
	>
		<input type="hidden" name="status" value={jobStatus === 'rejected' ? 'new' : 'rejected'} />
		<button
			type="submit"
			class="
                flex items-center justify-center gap-2 rounded-lg border px-4 py-2 whitespace-nowrap transition-colors {jobStatus ===
			'rejected'
				? 'border-red-500 bg-red-500 text-white'
				: 'border-[var(--dash-border)] text-[var(--dash-text)] hover:bg-[var(--dash-bg)]'}
              "
			title={jobStatus === 'rejected'
				? 'Show this job in your lists again'
				: 'Hide this job from your lists'}
		>
			<FontAwesomeIcon icon={faEyeSlash} class="h-4 w-4" />
			{jobStatus === 'rejected' ? 'Hidden' : 'Hide'}
		</button>
	</form>

	<form
		method="POST"
		action={isSaved ? '?/unsaveJob' : '?/saveJob'}
		use:enhance={() => {
			isSaving = true;
			const wasSaved = isSaved;
			return async ({ result, update }) => {
				if (result.type === 'success' && !wasSaved) {
					track('job_saved');
				}
				await update();
				isSaving = false;
			};
		}}
	>
		<button
			type="submit"
			disabled={isSaving}
			class="
                flex items-center justify-center gap-2 rounded-lg border px-4 py-2 whitespace-nowrap transition-colors {isSaved
				? 'border-[var(--dash-primary)] bg-[var(--dash-primary)] text-white'
				: 'border-[var(--dash-border)] text-[var(--dash-text)] hover:bg-[var(--dash-bg)]'} disabled:opacity-50
              "
			title={isSaved ? 'Unsave job' : 'Save job'}
		>
			<FontAwesomeIcon icon={isSaved ? faStarSolid : faStarRegular} class="h-4 w-4" />
			{isSaved ? 'Saved' : 'Save'}
		</button>
	</form>

	<div class="ml-auto">
		{#if existingApplication}
			<a
				href={resolve('/(app)/applications/[id]', {
					id: String(existingApplication.id)
				})}
				class="flex items-center gap-2 rounded-lg border border-[var(--dash-success)] bg-[var(--dash-success-light)] px-4 py-2 whitespace-nowrap text-[var(--dash-success)] transition-colors hover:bg-[var(--dash-success)] hover:text-white"
			>
				<FontAwesomeIcon icon={faPaperPlane} class="h-4 w-4" />
				View Application
				<span class="text-xs">({getStatusLabel(existingApplication.status)})</span>
			</a>
		{:else}
			<form
				method="POST"
				action="?/startApplication"
				use:enhance={() =>
					async ({ result, update }) => {
						if (result.type === 'redirect' || result.type === 'success') {
							track('application_created');
						}
						await update();
					}}
			>
				<button
					type="submit"
					class="flex items-center justify-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 whitespace-nowrap text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
				>
					<FontAwesomeIcon icon={faPaperPlane} class="h-4 w-4" />
					Start Application
				</button>
			</form>
		{/if}
	</div>
</div>
