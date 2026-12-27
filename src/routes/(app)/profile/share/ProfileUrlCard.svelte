<!--
	The profile's part of every public address: /p/<slug>, and each share link
	under it. Saved with a button rather than as you type, unlike the profile
	pages: a link is looked up by this, so each saved value breaks the links
	that carry the one before it.
-->
<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import Card from '../../components/Card.svelte';
	import { saveProfileFields } from '../(data)/profile-card.ts';

	let { profileId, slug }: { profileId: number; slug: string | null } = $props();

	const saved = $derived(slug ?? '');
	// Follows the saved one, which the server may have tidied ("Alex M" → "alex-m").
	let value = $derived(saved);
	let busy = $state(false);
	let error = $state('');

	const changed = $derived(value.trim() !== saved);

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (busy || !changed || !value.trim()) return;
		busy = true;
		error = '';
		try {
			await saveProfileFields(profileId, { slug: value.trim() }, { slug: saved });
			await refreshAll();
			// What was typed can tidy up to the address it already had, and then
			// nothing comes back changed to follow.
			value = saved;
		} catch (e) {
			error = e instanceof Error ? e.message : 'Save failed';
		} finally {
			busy = false;
		}
	}
</script>

<Card padding="lg">
	<form onsubmit={save}>
		<label for="slug" class="mb-1 block font-medium text-[var(--dash-text)]">Profile URL</label>
		<p class="mb-3 text-sm text-[var(--dash-text-secondary)]">
			The start of your public link and of every private link. Lowercase letters, numbers and
			hyphens.
		</p>
		<div class="flex flex-wrap items-center gap-2">
			<span class="text-sm text-[var(--dash-text-secondary)]">/p/</span>
			<input
				type="text"
				id="slug"
				bind:value
				autocomplete="off"
				maxlength="50"
				placeholder="your-profile-name"
				class="min-w-0 flex-1 rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
			/>
			<button
				type="submit"
				disabled={busy || !changed || !value.trim()}
				class="rounded-md bg-[var(--dash-primary)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
			>
				{busy ? 'Saving…' : 'Save'}
			</button>
		</div>
		{#if changed && saved}
			<p class="mt-2 text-sm text-[var(--dash-text)]">
				Links you have already sent use the old address and stop working when you save.
			</p>
		{/if}
		{#if error}
			<p class="mt-2 text-sm text-[var(--dash-error)]" role="alert">{error}</p>
		{/if}
	</form>
</Card>
