<script lang="ts">
	// One theme in the list: its name, the buttons to rename, design and delete it, and
	// the editor under it while that is open.
	import type { PageData } from './$types';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faPalette, faPencil, faTrash } from '@fortawesome/free-solid-svg-icons';
	import type { ThemeMediaSlot } from '#lib/media-library.ts';
	import { themeSections } from '#lib/portfolio-themes.ts';
	import { assetUrl } from '#lib/presentation-templates.ts';
	import Card from '../../components/Card.svelte';
	import ThemeDesignForm from './ThemeDesignForm.svelte';
	import ThemeImages from './ThemeImages.svelte';
	import type { Theme, ThemeEditor } from './theme-editor.svelte';

	interface Props {
		theme: Theme;
		editor: ThemeEditor;
		layouts: PageData['layouts'];
		fonts: PageData['fonts'];
		/** The theme being renamed, one at a time for the whole list. */
		renamingId: number | null;
		renameValue: string;
		onDelete: () => void;
		/** Open the media library for one of this theme's image slots. */
		onPick: (slot: ThemeMediaSlot) => void;
	}

	let {
		theme,
		editor,
		layouts,
		fonts,
		renamingId = $bindable(),
		renameValue = $bindable(),
		onDelete,
		onPick
	}: Props = $props();
</script>

<Card>
	<div class="flex items-start gap-4 p-4">
		{#if theme.config.thumbnail}
			<img src={assetUrl(theme.config.thumbnail)} alt="" class="h-16 w-16 rounded object-cover" />
		{:else}
			<div
				class="flex h-16 w-16 items-center justify-center rounded"
				style:background={theme.config.accent ?? 'var(--dash-bg)'}
			>
				<FontAwesomeIcon icon={faPalette} class="h-6 w-6 text-white/80" />
			</div>
		{/if}

		<div class="min-w-0 flex-1">
			{#if renamingId === theme.id}
				<form
					method="POST"
					action="?/rename"
					use:enhance={() =>
						async ({ update }) => {
							await update();
							renamingId = null;
						}}
					class="flex gap-2"
				>
					<input type="hidden" name="themeId" value={theme.id} />
					<input
						name="name"
						bind:value={renameValue}
						required
						class="flex-1 rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-[var(--dash-text)]"
					/>
					<button type="submit" class="text-sm text-[var(--dash-primary)]">Save</button>
					<button
						type="button"
						onclick={() => (renamingId = null)}
						class="text-sm text-[var(--dash-text-secondary)]"
					>
						Cancel
					</button>
				</form>
			{:else}
				<h3 class="truncate font-medium text-[var(--dash-text)]">{theme.name}</h3>
				<p class="text-sm text-[var(--dash-text-secondary)]">
					<code class="text-xs">{theme.slug}</code>
					· {themeSections(theme.config).length} sections
				</p>
			{/if}
		</div>

		<div class="flex shrink-0 gap-2">
			<button
				type="button"
				title="Rename"
				onclick={() => {
					renamingId = theme.id;
					renameValue = theme.name;
				}}
				class="p-2 text-[var(--dash-text-secondary)] hover:text-[var(--dash-primary)]"
			>
				<FontAwesomeIcon icon={faPencil} class="h-4 w-4" />
			</button>
			<button
				type="button"
				onclick={() => editor.openEditor(theme)}
				class="rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)]"
			>
				{editor.editingId === theme.id ? 'Close' : 'Design'}
			</button>
			<button
				type="button"
				title="Delete"
				onclick={onDelete}
				class="p-2 text-[var(--dash-text-secondary)] hover:text-red-600"
			>
				<FontAwesomeIcon icon={faTrash} class="h-4 w-4" />
			</button>
		</div>
	</div>

	{#if editor.editingId === theme.id}
		<div class="border-t border-[var(--dash-border)] p-4">
			<ThemeDesignForm {theme} {editor} {layouts} {fonts} />
			<ThemeImages {theme} {editor} {onPick} />
		</div>
	{/if}
</Card>
