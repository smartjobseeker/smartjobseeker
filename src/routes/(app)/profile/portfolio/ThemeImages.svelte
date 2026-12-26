<script lang="ts">
	// The images of one theme, each slot filled by an upload or from the media library.
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faImage, faXmark } from '@fortawesome/free-solid-svg-icons';
	import type { ThemeMediaSlot } from '#lib/media-library.ts';
	import { assetUrl } from '#lib/presentation-templates.ts';
	import type { Theme, ThemeEditor } from './theme-editor.svelte';

	interface Props {
		theme: Theme;
		editor: ThemeEditor;
		/** Open the media library for a slot. */
		onPick: (slot: ThemeMediaSlot) => void;
	}

	let { theme, editor, onPick }: Props = $props();

	const ASSET_SLOTS = [
		{ key: 'logo', label: 'Logo', hint: 'Shown in the site header.' },
		{ key: 'hero', label: 'Hero image', hint: 'Wide image behind the header.' },
		{ key: 'ogImage', label: 'Social preview', hint: 'Image used when the link is shared.' },
		{ key: 'favicon', label: 'Favicon', hint: 'The browser tab icon.' },
		{
			key: 'photo',
			label: 'Photo',
			hint: 'Beside the About me (showcase). Without one, your profile photo.'
		},
		{ key: 'thumbnail', label: 'Thumbnail', hint: 'Shown in this list.' }
	] as const;
</script>

<!--
	Images are their own forms rather than fields on the one above:
	each is a separate row in presentation_template_assets, and a
	multipart submit that also carried the design fields would make
	"change the logo" and "change the accent" one undoable act.
-->
<div class="mt-6 border-t border-[var(--dash-border)] pt-4">
	<h4 class="mb-3 flex items-center gap-2 text-sm font-medium text-[var(--dash-text)]">
		<FontAwesomeIcon icon={faImage} class="h-4 w-4" />
		Images
	</h4>
	<p class="mb-3 text-xs text-[var(--dash-text-secondary)]">
		A version set to Anonymous shows none of these, and none of the texts or the web address you set
		here.
	</p>
	<div class="flex flex-col gap-3">
		{#each ASSET_SLOTS as slot (slot.key)}
			{@const current =
				slot.key === 'thumbnail'
					? theme.config.thumbnail
					: theme.config.assets?.[slot.key as 'logo' | 'hero' | 'ogImage' | 'favicon' | 'photo']}
			<div class="flex items-center gap-3">
				{#if current}
					<img src={assetUrl(current)} alt="" class="h-10 w-10 rounded object-cover" />
				{:else}
					<div class="h-10 w-10 rounded border border-dashed border-[var(--dash-border)]"></div>
				{/if}
				<div class="min-w-0 flex-1">
					<p class="text-sm text-[var(--dash-text)]">{slot.label}</p>
					<p class="text-xs text-[var(--dash-text-secondary)]">{slot.hint}</p>
				</div>
				<button
					type="button"
					onclick={() => onPick(slot.key)}
					class="rounded-lg border border-[var(--dash-border)] px-2 py-1 text-xs text-[var(--dash-text)] hover:border-[var(--dash-primary)]"
				>
					Library
				</button>
				<form
					method="POST"
					action="?/uploadAsset"
					enctype="multipart/form-data"
					use:enhance={() => editor.keepState(theme.id)}
					class="flex items-center gap-2"
				>
					<input type="hidden" name="themeId" value={theme.id} />
					<input type="hidden" name="slot" value={slot.key} />
					<input
						type="file"
						name="file"
						accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/avif,image/tiff"
						onchange={(e) => e.currentTarget.form?.requestSubmit()}
						class="max-w-[12rem] text-xs text-[var(--dash-text-secondary)]"
					/>
				</form>
				{#if current}
					<form method="POST" action="?/removeAsset" use:enhance={() => editor.keepState(theme.id)}>
						<input type="hidden" name="themeId" value={theme.id} />
						<input type="hidden" name="slot" value={slot.key} />
						<button
							type="submit"
							title="Remove"
							class="p-2 text-[var(--dash-text-secondary)] hover:text-red-600"
						>
							<FontAwesomeIcon icon={faXmark} class="h-4 w-4" />
						</button>
					</form>
				{/if}
			</div>
		{/each}
	</div>
</div>
