<script lang="ts">
	/*
	 * activityHref is a prop, resolved by the page that owns the application id.
	 * This component only renders what it is handed, so the rule has nothing
	 * to check.
	 */
	/**
	 * The offer terms the summariser pulled out of this application's activity
	 * entries, on the overview page.
	 *
	 * These have existed in `applications.offer_terms` since the comparison spine
	 * shipped, read only by the assistant's prompt — so `respond_by`, a hard
	 * deadline sitting in the database, could only be reached by asking the chat.
	 * This card is that data addressed to the person it belongs to.
	 *
	 * Everything here was read out of free text by a model, so the card says
	 * where it came from and links to the entries: a figure printed on the
	 * overview page reads as the app asserting it, which is a stronger claim than
	 * the same figure in a chat bubble, and someone will act on it without going
	 * back to the transcript.
	 *
	 * For the same reason it can be put right here: another amount, or none. That
	 * goes into the activity as a note (the `correctPay` action), because the
	 * terms are read from the entries again whenever one changes. With no offer
	 * yet, on an application that has got that far, it only offers to add one.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faFileSignature,
		faPencil,
		faPlus,
		faTriangleExclamation,
		faChevronRight
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../components/Card.svelte';
	import PayForm from './PayForm.svelte';
	import { deadlineState, formatOfferAmount, type OfferTerms } from '#lib/application-offer.ts';
	import { formatDate } from '#lib/format-date.ts';
	import { timeAgo } from '#lib/format.ts';

	let {
		applicationId,
		offer,
		accepted,
		postedCurrency,
		postedPeriod,
		activityHref,
		extractedAt
	}: {
		applicationId: number;
		/** Null when none is known yet. */
		offer: OfferTerms | null;
		/** Accepted, so these are the terms agreed on. */
		accepted: boolean;
		/** What the posting's pay is in, for an amount added from nothing. */
		postedCurrency: string | null;
		postedPeriod: string | null;
		activityHref: string;
		extractedAt: Date | string | null;
	} = $props();

	let amount = $derived(offer ? formatOfferAmount(offer) : null);
	let deadline = $derived(deadlineState(offer?.respond_by ?? null));

	/** Only the terms that were actually stated — no "not specified" rows. */
	let terms = $derived(
		[
			{ label: 'Bonus', value: offer?.bonus },
			{ label: 'Equity', value: offer?.equity },
			{
				label: 'Starts',
				value: offer?.start_date ? formatDate(offer.start_date, { fallback: '' }) : null
			}
		].filter((t) => !!t.value)
	);

	let editing = $state(false);

	const deadlineTone: Record<string, string> = {
		passed: 'bg-[var(--dash-error-light)] text-[var(--dash-error)] border-[var(--dash-error)]',
		urgent: 'bg-[var(--dash-error-light)] text-[var(--dash-error)] border-[var(--dash-error)]',
		soon: 'bg-[var(--dash-warning-light)] text-[var(--dash-warning)] border-[var(--dash-warning)]',
		normal: 'bg-[var(--dash-bg)] text-[var(--dash-text-secondary)] border-[var(--dash-border)]'
	};
</script>

<Card padding="lg">
	<div class="space-y-4">
		<div class="flex items-center gap-2">
			<FontAwesomeIcon icon={faFileSignature} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
			<h2 class="flex-1 text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">
				{accepted ? 'Agreed' : 'Offer'}
			</h2>
			{#if offer && !editing}
				<button
					type="button"
					onclick={() => (editing = true)}
					class="-m-2 rounded-md p-2 text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-primary)]"
					aria-label="Edit the amount"
					title="Edit"
				>
					<FontAwesomeIcon icon={faPencil} class="h-4 w-4" />
				</button>
			{/if}
		</div>

		{#if editing}
			<PayForm
				{applicationId}
				{offer}
				{accepted}
				{postedCurrency}
				{postedPeriod}
				onclose={() => (editing = false)}
			/>
		{:else if !offer}
			<button
				type="button"
				onclick={() => (editing = true)}
				class="inline-flex items-center gap-2 rounded-lg border border-[var(--dash-border)] px-3 py-2 text-sm text-[var(--dash-text)] transition-colors hover:border-[var(--dash-primary)] hover:text-[var(--dash-primary)]"
			>
				<FontAwesomeIcon icon={faPlus} class="h-3.5 w-3.5" />
				Add amount
			</button>
		{/if}

		{#if amount && !editing}
			<p class="text-2xl font-bold text-[var(--dash-text)]">{amount}</p>
		{/if}

		{#if deadline && offer?.respond_by && !accepted}
			<div
				class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border px-3 py-2 text-sm font-medium {deadlineTone[
					deadline.tone
				]}"
			>
				{#if deadline.tone !== 'normal'}
					<FontAwesomeIcon icon={faTriangleExclamation} class="h-3.5 w-3.5 flex-shrink-0" />
				{/if}
				<span>
					{deadline.tone === 'passed' ? 'Was due' : 'Respond by'}
					{formatDate(offer.respond_by, { fallback: offer.respond_by })}
				</span>
				<span class="opacity-80">&middot; {deadline.label}</span>
			</div>
		{/if}

		{#if terms.length > 0}
			<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
				{#each terms as term (term.label)}
					<dt class="text-[var(--dash-text-muted)]">{term.label}</dt>
					<dd class="text-[var(--dash-text)]">{term.value}</dd>
				{/each}
			</dl>
		{/if}

		{#if offer?.notes}
			<p class="text-sm leading-relaxed whitespace-pre-wrap text-[var(--dash-text-secondary)]">
				{offer.notes}
			</p>
		{/if}

		{#if offer}
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href={activityHref}
				title="Read by AI from your activity"
				class="inline-flex items-center gap-1 text-xs text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-primary)]"
			>
				From Activity{extractedAt ? `, ${timeAgo(extractedAt)}` : ''}
				<FontAwesomeIcon icon={faChevronRight} class="h-2.5 w-2.5" />
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/if}
	</div>
</Card>
