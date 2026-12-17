<script lang="ts">
	/**
	 * A project's own logo, for the project that has one. It goes on the
	 * project's slide when the project is featured on the site, so it sits on
	 * the Where it shows tab with the switches that put it there; the
	 * screenshots are on the Materials tab (`ProjectImages`).
	 *
	 * Most projects have no logo, and a role's project borrows its employer's,
	 * so the logo is a link until one is set rather than an empty box.
	 */
	import MediaUpload from '#lib/components/MediaUpload.svelte';
	import Card from '../../components/Card.svelte';

	interface Props {
		entityType: 'side_project' | 'work_experience_project';
		entityId: number;
		logoUrl: string | null;
		/** Where the logo goes when there is one, in the sentence beside it. */
		logoNote: string;
		/** For a page that shows the logo outside this card, such as its header. */
		onChanged?: () => void;
	}

	let { entityType, entityId, logoUrl = $bindable(), logoNote, onChanged }: Props = $props();

	let showLogo = $state(false);
</script>

<Card padding="lg">
	<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Logo</h2>
	{#if logoUrl || showLogo}
		<div class="max-w-xs">
			<MediaUpload
				{entityType}
				{entityId}
				field="logo"
				currentUrl={logoUrl}
				label="Project logo"
				showHint={false}
				onUpload={(url) => {
					logoUrl = url;
					onChanged?.();
				}}
				onDelete={() => {
					logoUrl = null;
					showLogo = false;
					onChanged?.();
				}}
			/>
		</div>
		<p class="mt-2 text-xs text-[var(--dash-text-secondary)]">{logoNote}</p>
	{:else}
		<p class="text-sm text-[var(--dash-text-secondary)]">
			<button
				type="button"
				onclick={() => (showLogo = true)}
				class="text-[var(--dash-primary)] hover:underline"
			>
				Add a logo
			</button>
			if the project has a mark of its own. {logoNote}
		</p>
	{/if}
</Card>
