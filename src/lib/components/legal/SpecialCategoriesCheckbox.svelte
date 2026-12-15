<script lang="ts">
	/*
	 * The explicit consent a CV or document upload asks for once, beside the
	 * upload itself (`legal/special-categories.ts`). Its value is the version
	 * it was shown with, so the server can refuse a yes to wording that has
	 * changed since the page loaded. Renders nothing when `consent` is null:
	 * given already, or this instance asks for none.
	 *
	 * A form posts it as a field and `required` holds the submit until it is
	 * ticked. A fetch reads `checked`, appends the version itself and passes
	 * `required={false}`, since the box may sit inside a form it does not
	 * belong to.
	 */
	import { resolve } from '$app/paths';

	let {
		consent,
		checked = $bindable(false),
		required = true
	}: {
		consent: { version: string; text: string } | null;
		checked?: boolean;
		required?: boolean;
	} = $props();
</script>

{#if consent}
	<label
		class="flex items-start gap-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] p-3 text-sm text-[var(--dash-text-secondary)]"
	>
		<input
			type="checkbox"
			name="special_categories_consent"
			value={consent.version}
			bind:checked
			{required}
			class="mt-0.5 h-4 w-4 flex-shrink-0 rounded border-[var(--dash-border-input)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
		/>
		<span>
			{consent.text}
			<a
				href={resolve('privacy')}
				target="_blank"
				class="font-medium text-[var(--dash-primary)] hover:text-[var(--dash-primary-hover)]"
			>
				Privacy policy
			</a>
		</span>
	</label>
{/if}
