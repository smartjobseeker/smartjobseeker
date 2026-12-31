<script lang="ts">
	/**
	 * What they offer or what was agreed, put right: another amount, or none. For
	 * the Overview's card and the Salary tab, which both show it; the action is
	 * the Overview's. Saving takes a few seconds, because it goes into the
	 * activity as a note and the activity is then read again.
	 */
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { untrack } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faTrash } from '@fortawesome/free-solid-svg-icons';
	import AmountFields from './AmountFields.svelte';
	import type { OfferTerms } from '#lib/application-offer.ts';
	import { normalizeSalaryPeriod } from '#lib/salary/conversion.ts';

	let {
		applicationId,
		offer,
		accepted,
		postedCurrency,
		postedPeriod,
		onclose
	}: {
		applicationId: number;
		/** Null when none is known yet. */
		offer: OfferTerms | null;
		/** Accepted, so these are the terms agreed on. */
		accepted: boolean;
		/** What the posting's pay is in, for an amount added from nothing. */
		postedCurrency: string | null;
		postedPeriod: string | null;
		onclose: () => void;
	} = $props();

	// Seeded once: the form is made when it opens, and is theirs from then on.
	let amount = $state(untrack(() => (offer?.base != null ? String(offer.base) : '')));
	let currency = $state(untrack(() => offer?.currency || postedCurrency || 'EUR'));
	let period = $state<string>(
		untrack(
			() => normalizeSalaryPeriod(offer?.period) ?? normalizeSalaryPeriod(postedPeriod) ?? 'month'
		)
	);

	let saving = $state(false);
	let failed = $state<string | null>(null);

	function handleSave() {
		saving = true;
		failed = null;
		return async ({ result }: { result: { type: string; data?: Record<string, unknown> } }) => {
			// Not `update()`: the action is the Overview's, so from the Salary tab
			// that would leave for the Overview.
			if (result.type === 'success') await refreshAll();
			saving = false;
			if (result.type === 'success') onclose();
			else failed = String(result.data?.error ?? 'Could not save this.');
		};
	}
</script>

<form
	method="POST"
	action="{resolve('/(app)/applications/[id]', { id: String(applicationId) })}?/correctPay"
	use:enhance={handleSave}
	class="space-y-3"
>
	<AmountFields
		names={{ amount: 'amount', currency: 'currency', period: 'period' }}
		bind:amount
		bind:currency
		bind:period
	/>
	{#if failed}
		<p class="text-sm text-[var(--dash-error)]">{failed}</p>
	{/if}
	<div class="flex flex-wrap items-center justify-end gap-2">
		{#if offer}
			<button
				type="submit"
				name="none"
				value="1"
				formnovalidate
				disabled={saving}
				class="mr-auto flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm text-[var(--dash-error)] transition-colors hover:bg-[var(--dash-error-light)] disabled:opacity-50"
			>
				<FontAwesomeIcon icon={faTrash} class="h-3.5 w-3.5" />
				{accepted ? 'Not agreed' : 'No offer'}
			</button>
		{/if}
		<button
			type="button"
			onclick={onclose}
			disabled={saving}
			class="rounded-lg border border-[var(--dash-border)] px-4 py-2 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-50"
		>
			Cancel
		</button>
		<button
			type="submit"
			disabled={saving}
			class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50"
		>
			{saving ? 'Saving…' : 'Save'}
		</button>
	</div>
</form>
