<script lang="ts">
	/**
	 * Whether this application is read without the applicant's name.
	 *
	 * Asked about before it is saved, either way, where saving replaces the
	 * stored PDF, since a checkbox is easily clicked by accident: the action takes
	 * down the files that name them and renders this application's version again
	 * (see `setAnonymous`). The spinner stays up for that whole render.
	 */
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCircleNotch } from '@fortawesome/free-solid-svg-icons';
	import { ANONYMOUS_DESCRIPTION } from '#lib/resume-anonymity.ts';
	import { applyInPlace } from '../../../components/form-answer';

	let {
		anonymous,
		reprints = false
	}: {
		/** Whether this application is marked as read without names. */
		anonymous: boolean;
		/**
		 * Whether saving makes the PDF again: only of this job's own version, since
		 * other jobs use a general one too.
		 */
		reprints?: boolean;
	} = $props();

	let saving = $state(false);
	let problem = $state('');
	/** What the box was put on, until it is confirmed or taken back. */
	let wanted = $state<boolean | null>(null);
</script>

<form
	method="POST"
	action="?/setAnonymous"
	use:enhance={() => {
		saving = true;
		problem = '';
		return async ({ result }) => {
			problem = await applyInPlace(result);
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
				if (!reprints) e.currentTarget.form?.requestSubmit();
			}}
			class="mt-0.5 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
		/>
		<span>
			<span class="font-medium">Anonymous application</span>
			{#if saving}
				<span class="ml-1 text-xs text-[var(--dash-text-secondary)]">
					<FontAwesomeIcon icon={faCircleNotch} spin class="h-3 w-3" />
					{reprints ? 'Making the PDF again…' : 'Saving…'}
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
	{#if reprints && wanted !== null && !saving}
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
	{#if problem}
		<p role="alert" class="mt-2 pl-6 text-xs text-[var(--dash-error)]">{problem}</p>
	{/if}
</form>
