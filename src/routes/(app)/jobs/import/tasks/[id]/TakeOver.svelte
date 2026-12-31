<script lang="ts">
	// For the owner of a device whose browser somebody else has, or anybody whose
	// own import has it: end that, after asking, and go on with what they wanted
	// once the browser is free.
	import Spinner from '#lib/components/Spinner.svelte';
	import { takeOverOffer, type TakeOverOffer } from './take-over';

	let {
		offer,
		onfree,
		onrefused
	}: {
		offer: TakeOverOffer;
		onfree: () => void;
		/** It did not work: why, and what can be ended instead by now. */
		onrefused: (message: string, offer: TakeOverOffer | null) => void;
	} = $props();

	let busy = $state(false);

	const question = $derived(
		offer.own
			? 'Stop your other import and open the browser? What it has imported so far is kept.'
			: offer.takeOver === 'import'
				? "Take over the browser? This stops the other person's import. What it has imported so far is kept."
				: 'Take over the browser? This closes it for the person who has it open now.'
	);

	async function takeOver() {
		if (!confirm(question)) return;
		busy = true;
		try {
			const res = await fetch(`/api/tunnel/take-over/${offer.apiKeyId}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ takeOver: offer.takeOver, runId: offer.runId })
			});
			if (res.ok) return onfree();
			const body = await res.json().catch(() => null);
			onrefused(body?.message || 'The browser could not be taken back', takeOverOffer(body));
		} catch {
			onrefused('The browser could not be taken back', offer);
		} finally {
			busy = false;
		}
	}
</script>

<button
	type="button"
	onclick={takeOver}
	disabled={busy}
	class="inline-flex items-center gap-1.5 rounded border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-1 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg-hover)] disabled:opacity-50"
>
	{#if busy}
		<Spinner size="w-3 h-3" />
		{offer.takeOver === 'import' ? 'Stopping the import...' : 'Taking over...'}
	{:else}
		{offer.own ? 'Stop it and open' : 'Take over'}
	{/if}
</button>
