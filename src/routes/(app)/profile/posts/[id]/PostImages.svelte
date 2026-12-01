<!--
	The pictures a post's body shows. Picking one draws it from the media
	library and records it for the post (server/posts/images.ts), which is what
	lets a reader's page load it; the Markdown to paste into the text is copied
	at once and stays listed here.
-->
<script lang="ts">
	import { deserialize } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCopy, faImage, faTrash } from '@fortawesome/free-solid-svg-icons';
	import MediaPicker from '#lib/components/media/MediaPicker.svelte';
	import type { Crop } from '#lib/media-library.ts';

	interface Image {
		renditionId: string;
		url: string;
		width: number;
		height: number;
		markdown: string;
	}

	interface Props {
		images: Image[];
	}

	let { images }: Props = $props();

	let picking = $state(false);
	let copied = $state<string | null>(null);
	let error = $state<string | null>(null);

	async function action(name: string, body: FormData) {
		const response = await fetch(`?/${name}`, {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		});
		return deserialize(await response.text());
	}

	async function copy(image: Image) {
		try {
			await navigator.clipboard.writeText(image.markdown);
			copied = image.renditionId;
			setTimeout(() => {
				if (copied === image.renditionId) copied = null;
			}, 2000);
		} catch {
			// No clipboard (an insecure origin, a refused permission): the
			// Markdown is on screen to copy by hand.
			copied = null;
		}
	}

	async function pick(itemId: number, crop: Crop | null) {
		const body = new FormData();
		body.set('itemId', String(itemId));
		if (crop) body.set('crop', JSON.stringify(crop));
		const result = await action('addImage', body);
		if (result.type !== 'success') throw new Error('Could not add that picture');
		const image = result.data?.image as Image | undefined;
		await refreshAll();
		if (image) await copy(image);
	}

	async function remove(image: Image) {
		error = null;
		const body = new FormData();
		body.set('renditionId', image.renditionId);
		const result = await action('removeImage', body);
		if (result.type !== 'success') error = 'Could not remove that picture';
		await refreshAll();
	}
</script>

<div>
	<div class="mb-2 flex items-center justify-between gap-2">
		<p class="text-sm font-medium text-[var(--dash-text-secondary)]">Pictures in the post</p>
		<button
			type="button"
			onclick={() => (picking = true)}
			class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)]"
		>
			<FontAwesomeIcon icon={faImage} class="h-3.5 w-3.5" />
			Add a picture
		</button>
	</div>
	<p class="text-xs text-[var(--dash-text-secondary)]">
		Pick one from your media library and paste the line it copies where it should go in the text.
		Pictures from anywhere else don't show on the published post.
	</p>

	{#if images.length > 0}
		<ul class="mt-3 space-y-2">
			{#each images as image (image.renditionId)}
				<li class="flex items-center gap-3">
					<img
						src={image.url}
						alt=""
						class="h-12 w-16 shrink-0 rounded border border-[var(--dash-border)] object-cover"
					/>
					<code
						class="min-w-0 flex-1 truncate rounded bg-[var(--dash-bg-inset)] px-2 py-1 text-xs text-[var(--dash-text)]"
						title={image.markdown}
					>
						{image.markdown}
					</code>
					<button
						type="button"
						onclick={() => copy(image)}
						class="inline-flex items-center gap-1 text-xs text-[var(--dash-primary)] hover:underline"
					>
						<FontAwesomeIcon icon={faCopy} class="h-3 w-3" />
						{copied === image.renditionId ? 'Copied' : 'Copy'}
					</button>
					<button
						type="button"
						onclick={() => remove(image)}
						class="text-[var(--dash-text-muted)] hover:text-[var(--dash-error)]"
						aria-label="Remove this picture"
					>
						<FontAwesomeIcon icon={faTrash} class="h-3.5 w-3.5" />
					</button>
				</li>
			{/each}
		</ul>
	{/if}
	{#if error}
		<p class="mt-2 text-xs text-[var(--dash-error)]">{error}</p>
	{/if}
</div>

{#if picking}
	<MediaPicker
		title="A picture for the post"
		kind="photo"
		onpick={pick}
		onclose={() => (picking = false)}
	/>
{/if}
