<script lang="ts">
	/**
	 * Whether this application is read without the applicant's name.
	 *
	 * Asked about before it is saved, either way, because saving replaces the
	 * stored PDF and a checkbox is easily clicked by accident: the action takes
	 * down the files that name them and renders this application's version again
	 * (see `setAnonymous`). The spinner stays up for that whole render.
	 */
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCircleNotch } from '@fortawesome/free-solid-svg-icons';
	import { ANONYMOUS_DESCRIPTION } from '#lib/resume-anonymity.ts';

	let {
		anonymous
	}: {
		/** Whether this application is marked as read without names. */
		anonymous: boolean;
	} = $props();

	let saving = $state(false);
	/** What the box was put on, until it is confirmed or taken back. */
	let wanted = $state<boolean | null>(null);
</script>

<form
	method="POST"
	action="?/setAnonymous"
	use:enhance={() => {
		saving = true;
		return async ({ update }) => {
			await update({ reset: false });
			saving = false;
			wanted = null;
		};
	}}
>
	<label class="flex cursor-pointer items-start gap-2 text-sm text-[var(--dash-text)]">
		<input
			type="checkbox"
			name="anonymous"
			checked={wanted ?? anonymous}
			disabled={saving}
			onchange={(e) => {
				const on = e.currentTarget.checked;
				wanted = on === anonymous ? null : on;
			}}
			class="mt-0.5 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
		/>
		<span>
			<span class="font-medium">Anonymous application</span>
			{#if saving}
				<span class="ml-1 text-xs text-[var(--dash-text-secondary)]">
					<FontAwesomeIcon icon={faCircleNotch} spin class="h-3 w-3" />
					Making the PDF again…
				</span>
			{/if}
			<span class="mt-0.5 block text-xs text-[var(--dash-text-secondary)]">
				For an employer that reads applications without names. {ANONYMOUS_DESCRIPTION}
				{#if anonymous}
					Send them the PDF rather than a link: a link's address carries your name.
				{/if}
			</span>
		</span>
	</label>
	{#if wanted !== null && !saving}
		<div class="mt-2 flex flex-wrap items-center gap-3 pl-6 text-xs">
			<span class="text-[var(--dash-text)]">
				{wanted ? 'Make the PDF again without your name?' : 'Make the PDF again with your name?'}
			</span>
			<button
				type="submit"
				class="rounded-lg bg-[var(--dash-primary)] px-3 py-1.5 text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
			>
				{wanted ? 'Make it anonymous' : 'Put my name back'}
			</button>
			<button
				type="button"
				onclick={() => (wanted = null)}
				class="text-[var(--dash-text-secondary)] hover:underline"
			>
				Cancel
			</button>
		</div>
	{/if}
</form>
