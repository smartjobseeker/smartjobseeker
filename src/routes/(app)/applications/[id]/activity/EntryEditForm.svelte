<script lang="ts">
	/*
	 * Editing one entry in place. The host page must expose the `update` action.
	 */
	import { enhance } from '$app/forms';
	import { recordTypes } from '#lib/application-records.ts';
	import { rawId, type RecordEntry } from './activity-stream';
	import type { EntryActions } from './entry-actions.svelte.ts';

	let { entry, actions }: { entry: RecordEntry; actions: EntryActions } = $props();

	const { handleMutation } = $derived(actions);
</script>

<!--
  Editing is where the derived metadata becomes correctable. The
  form deliberately omits `step`: the update action treats an
  absent field as "leave alone" rather than "clear", so the stage
  derived at save time survives an edit that never mentions it.
-->
<form
	method="POST"
	action="?/update"
	use:enhance={() => handleMutation(() => (actions.editingId = null))}
	class="mt-2 space-y-2"
>
	<input type="hidden" name="id" value={rawId(entry.id)} />
	<input
		name="title"
		bind:value={actions.editTitle}
		class="w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1.5 text-sm text-[var(--dash-text)] focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
	/>
	<div class="flex gap-2">
		<select
			name="record_type"
			bind:value={actions.editType}
			class="rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1.5 text-xs text-[var(--dash-text)]"
		>
			{#each recordTypes as type (type.value)}
				<option value={type.value}>{type.label}</option>
			{/each}
		</select>
		<input
			type="date"
			name="event_date"
			bind:value={actions.editDate}
			class="rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1.5 text-xs text-[var(--dash-text)]"
		/>
	</div>
	<textarea
		name="content"
		bind:value={actions.editContent}
		rows={8}
		class="w-full resize-y rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1.5 text-xs text-[var(--dash-text)] focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
	></textarea>
	<div class="flex justify-end gap-2">
		<button
			type="button"
			onclick={() => (actions.editingId = null)}
			class="rounded-md border border-[var(--dash-border)] px-3 py-1.5 text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
		>
			Cancel
		</button>
		<button
			type="submit"
			class="rounded-md bg-[var(--dash-primary)] px-3 py-1.5 text-xs text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
		>
			Save
		</button>
	</div>
</form>
