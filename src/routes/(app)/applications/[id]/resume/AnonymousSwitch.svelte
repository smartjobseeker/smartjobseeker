<script lang="ts">
	/**
	 * Whether this application is read without the applicant's name.
	 *
	 * Saved the moment it changes, because saving is what makes the stored PDF
	 * anonymous: the action takes down the files that name them and renders this
	 * application's version again (see `setAnonymous`). The spinner stays up for
	 * that whole render.
	 */
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCircleNotch } from '@fortawesome/free-solid-svg-icons';
	import { ANONYMOUS_DESCRIPTION } from '#lib/resume-anonymity.ts';

	let {
		anonymous,
		stillNamed
	}: {
		/** Whether this application is marked as read without names. */
		anonymous: boolean;
		/** Whether the document going out names them all the same; see AnonymousCheck. */
		stillNamed: boolean;
	} = $props();

	let saving = $state(false);
</script>

<form
	method="POST"
	action="?/setAnonymous"
	use:enhance={() => {
		saving = true;
		return async ({ update }) => {
			await update({ reset: false });
			saving = false;
		};
	}}
>
	<label class="flex cursor-pointer items-start gap-2 text-sm text-[var(--dash-text)]">
		<input
			type="checkbox"
			name="anonymous"
			checked={anonymous}
			disabled={saving}
			onchange={(e) => e.currentTarget.form?.requestSubmit()}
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
</form>
{#if stillNamed && !saving}
	<!-- The switch is a screen or more below what the check found. -->
	<p class="mt-1 pl-6 text-xs text-amber-600">
		It still names you. <a href="#anonymous-check" class="underline">See where</a>
	</p>
{/if}
