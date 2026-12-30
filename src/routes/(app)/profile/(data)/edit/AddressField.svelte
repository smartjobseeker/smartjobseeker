<script lang="ts">
	/**
	 * One link of Basic Info. What is no web address stays in the box and is not
	 * saved, so a stray key can't replace a link that prints on a resume: the
	 * page leaves it out of its save (`savableAddress`), and this says so.
	 */
	import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import FieldHistory from '#lib/components/FieldHistory.svelte';
	import { profileUrl } from '#lib/other-profiles.ts';
	import { savableAddress } from '../profile-card.ts';

	interface Props {
		profileId: number;
		/** The column, and the input's id. */
		field: string;
		label: string;
		icon: IconDefinition;
		iconClass?: string;
		placeholder: string;
		value: string;
		/** What is stored, to go back to. */
		saved: string;
	}

	let {
		profileId,
		field,
		label,
		icon,
		iconClass = 'text-[var(--dash-text-secondary)]',
		placeholder,
		value = $bindable(),
		saved
	}: Props = $props();

	/** Left once: an address still being typed is not called wrong. */
	let visited = $state(false);
	const wrong = $derived(visited && value !== saved && !savableAddress(value));

	function leave() {
		visited = true;
		// A bare `github.com/alex` gets its https://, or it would be no link in print.
		value = profileUrl(value) ?? value;
	}
</script>

<div class="group/field">
	<div class="mb-1 flex items-center justify-between gap-2">
		<label for={field} class="block text-sm font-medium text-[var(--dash-text)]">
			<FontAwesomeIcon {icon} class="mr-1 h-4 w-4 {iconClass}" />
			{label}
		</label>
		<FieldHistory
			entity="profile"
			id={profileId}
			{field}
			{label}
			onrestore={(v) => {
				value = v;
				visited = true;
			}}
		/>
	</div>
	<input
		type="url"
		id={field}
		bind:value
		onchange={leave}
		autocomplete="off"
		aria-invalid={wrong}
		aria-describedby={wrong ? `${field}-wrong` : undefined}
		{placeholder}
		class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
	/>
	{#if wrong}
		<p id="{field}-wrong" class="mt-1 text-sm text-[var(--dash-error)]">
			This is not a web address, so it isn't saved yet.
			{#if saved && savableAddress(saved)}
				<button type="button" onclick={() => (value = saved)} class="underline">
					Put the saved one back
				</button>
			{/if}
		</p>
	{/if}
</div>
