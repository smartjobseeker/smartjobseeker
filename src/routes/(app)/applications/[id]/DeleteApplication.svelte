<script lang="ts">
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faTrash } from '@fortawesome/free-solid-svg-icons';
	import ConfirmModal from '../../profile/components/ConfirmModal.svelte';
	import { deleteApplicationMessage, type DeletableApplication } from '#lib/application-delete.ts';

	/**
	 * Delete, with a short confirm, from any tab of an application. It posts to
	 * the Overview's action, so it works the same under Texts or Activity.
	 * `label` and `class` let the just-started notice draw it as its own button.
	 */
	let {
		app,
		label = 'Delete',
		class:
			buttonClass = 'flex items-center gap-1.5 text-xs text-[var(--dash-text-muted)] transition-colors hover:text-red-500',
		icon = true
	}: {
		app: DeletableApplication & { id: number };
		label?: string;
		class?: string;
		icon?: boolean;
	} = $props();

	let open = $state(false);
	let form: HTMLFormElement | undefined = $state();
</script>

<button type="button" onclick={() => (open = true)} class={buttonClass}>
	{#if icon}<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />{/if}
	{label}
</button>

<form bind:this={form} method="POST" action="/applications/{app.id}?/delete" hidden></form>

<ConfirmModal
	isOpen={open}
	title="Delete this application?"
	message={deleteApplicationMessage(app)}
	confirmLabel="Delete"
	onCancel={() => (open = false)}
	onConfirm={() => {
		open = false;
		form?.requestSubmit();
	}}
/>
