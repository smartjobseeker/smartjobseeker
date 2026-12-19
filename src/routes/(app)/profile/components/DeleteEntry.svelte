<script lang="ts">
	/**
	 * The way to delete an entry, at the foot of its editor.
	 *
	 * A quiet row under a rule rather than a red "Danger Zone" card: the
	 * delete is rare and the page is for editing, so it should not draw the
	 * eye on every visit. What it destroys is still said in the row, and the
	 * confirm dialog the button opens says it again before anything happens.
	 * The button turns red only on hover or focus, when it is about to be used.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faTrash } from '@fortawesome/free-solid-svg-icons';
	import { inTabPanel } from '../../components/card-context';

	interface Props {
		/** What is deleted, as the row names it: "this work experience". */
		what: string;
		/** What goes with it and that it is for good, one sentence. */
		consequence: string;
		/** Opens the caller's confirm dialog. */
		onclick: () => void;
	}

	let { what, consequence, onclick }: Props = $props();

	// Under a nested tab bar it is the last section of the panel's box,
	// padded like one, rather than a row on the page.
	const section = inTabPanel() ? 'tab-section px-6 pb-5 max-sm:-mx-4 max-sm:px-4' : '';
</script>

<div
	class="flex flex-col gap-3 border-t border-[var(--dash-border)] pt-5 sm:flex-row sm:items-center sm:justify-between {section}"
>
	<div class="min-w-0">
		<p class="text-sm font-medium text-[var(--dash-text)]">Delete {what}</p>
		<p class="text-xs text-[var(--dash-text-muted)]">{consequence}</p>
	</div>
	<button
		type="button"
		{onclick}
		class="inline-flex shrink-0 items-center gap-2 self-start rounded-md border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text-secondary)] transition-colors hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-500 focus-visible:border-red-500/50 focus-visible:text-red-500 sm:self-auto"
	>
		<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />
		Delete…
	</button>
</div>
