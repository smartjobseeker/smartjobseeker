<script lang="ts">
	/**
	 * A project's pictures for the site, side by side in one card: its logo,
	 * for the project that has a mark of its own, and its screenshots, in
	 * order, the first of them the cover. Shared by side projects and a role's
	 * projects (sjs-ops planning/PROJECT-GALLERY.md), first on the project's
	 * Materials tab, where every picture of a role or a project is, ahead of
	 * the links and files. They are the one thing on that tab that goes public,
	 * so the card says so where it can be seen, not only in its InfoTip.
	 *
	 * The logo is one slot, saved by `MediaUpload` on its own; it goes on the
	 * project's slide when the project is featured.
	 *
	 * Every change is saved at once, a drag included, through
	 * `/api/media/<type>/<id>/gallery`; `onChanged` is for a page that shows a
	 * picture outside this card too, such as a header with the logo or the
	 * cover in it.
	 *
	 * A click on a screenshot opens it full size, where the arrow keys step
	 * through the rest; only the grip in its corner drags it.
	 */
	import { flip } from 'svelte/animate';
	import { dragHandle, dragHandleZone } from 'svelte-dnd-action';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faGripVertical, faImage, faStar, faTimes } from '@fortawesome/free-solid-svg-icons';
	import MediaPicker from '#lib/components/media/MediaPicker.svelte';
	import MediaUpload from '#lib/components/MediaUpload.svelte';
	import ImageLightbox from '#lib/components/media/ImageLightbox.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { PROJECT_IMAGE_SPEC, type Crop, type ProjectImageView } from '#lib/media-library.ts';
	import InfoTip from '#lib/components/InfoTip.svelte';
	import Card from '../../components/Card.svelte';

	interface Props {
		entityType: 'side_project' | 'work_experience_project';
		entityId: number;
		/** The screenshots as the page loaded them, in order. */
		images: ProjectImageView[];
		/** The logo as the page loaded it; the card keeps it from then on. */
		logoUrl: string | null;
		/** Where the logo goes, said in the card's InfoTip. */
		logoNote: string;
		onChanged?: () => void;
	}

	let {
		entityType,
		entityId,
		images,
		logoUrl = $bindable(),
		logoNote,
		onChanged
	}: Props = $props();

	const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/svg+xml,image/avif,image/tiff';
	const flipMs = 150;

	type Tile = ProjectImageView & { id: string };
	const tiles = (list: ProjectImageView[]): Tile[] =>
		list.map((image) => ({ ...image, id: image.renditionId }));

	// Follows the page's data, and takes each answer from the server locally
	// so a change shows before the page has loaded again.
	let gallery = $derived<Tile[]>(tiles(images));
	let busy = $state(false);
	let uploading = $state(0);
	let error = $state<string | null>(null);
	let dragging = $state(false);
	let showPicker = $state(false);
	/** The screenshot open full size, by its place in the gallery. */
	let previewIndex = $state<number | null>(null);
	const preview = $derived(previewIndex === null ? null : (gallery[previewIndex] ?? null));

	function step(by: number) {
		if (previewIndex === null || gallery.length === 0) return;
		previewIndex = (previewIndex + by + gallery.length) % gallery.length;
	}

	const endpoint = $derived(`/api/media/${entityType}/${entityId}/gallery`);
	const inputId = $derived(`gallery-upload-${entityType}-${entityId}`);

	async function send(init: RequestInit & { query?: string }): Promise<void> {
		const { query = '', ...request } = init;
		const response = await fetch(`${endpoint}${query}`, request);
		const body = await response.json().catch(() => ({}));
		if (!response.ok) throw new Error(body.message || 'That did not work');
		gallery = tiles(body.images);
		error = null;
		onChanged?.();
	}

	async function run(change: () => Promise<void>) {
		busy = true;
		try {
			await change();
		} catch (e) {
			error = e instanceof Error ? e.message : 'That did not work';
		} finally {
			busy = false;
		}
	}

	/** Upload the files one by one, each to the end, so they keep the order chosen. */
	async function upload(files: FileList | File[]) {
		const list = Array.from(files);
		if (list.length === 0) return;
		uploading = list.length;
		await run(async () => {
			for (const file of list) {
				const form = new FormData();
				form.append('file', file);
				await send({ method: 'POST', body: form });
				uploading -= 1;
			}
		});
		uploading = 0;
	}

	/** The picker closes itself once this resolves, and shows what it throws. */
	async function pick(itemId: number, crop: Crop | null) {
		await send({
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ itemId, crop })
		});
	}

	function saveOrder(order: string[]) {
		return run(() =>
			send({
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ order })
			})
		);
	}

	function makeCover(tile: Tile) {
		const rest = gallery.filter((t) => t.id !== tile.id).map((t) => t.id);
		return saveOrder([tile.id, ...rest]);
	}

	function remove(tile: Tile) {
		if (!confirm('Remove this screenshot? It stays in your media library.')) return;
		return run(() =>
			send({ method: 'DELETE', query: `?rendition=${encodeURIComponent(tile.renditionId)}` })
		);
	}

	function handleConsider(e: CustomEvent<{ items: Tile[] }>) {
		gallery = e.detail.items;
	}

	function handleFinalize(e: CustomEvent<{ items: Tile[] }>) {
		gallery = e.detail.items;
		void saveOrder(gallery.map((t) => t.id));
	}

	function handleDrop(event: DragEvent) {
		// A tile being dragged has no files; only a drop from outside uploads.
		const files = event.dataTransfer?.files;
		dragging = false;
		if (!files || files.length === 0) return;
		event.preventDefault();
		void upload(files);
	}
</script>

<Card padding="lg">
	<div class="mb-1 flex items-center gap-2">
		<h2 id="screenshots" class="scroll-mt-24 text-lg font-semibold text-[var(--dash-text)]">
			Logo and screenshots
		</h2>
		<InfoTip label="About the logo and screenshots">
			<p>
				Pictures of the project for your portfolio site, not used for job search or scoring.
				{logoNote}
			</p>
			<p>
				The first screenshot is the cover; drag one by its grip to change the order, or click it to
				see it full size.
			</p>
			<p>
				An image you add under Files &amp; source code instead stays private to you, as evidence of
				the work.
			</p>
			<p>
				JPEG, PNG, WebP, GIF, SVG, AVIF or TIFF, up to 25 MB each. The originals are kept in your
				media library.
			</p>
		</InfoTip>
	</div>
	<p class="mb-4 text-sm text-[var(--dash-text-secondary)]">Shown on your portfolio site.</p>

	{#if error}
		<p class="mb-3 text-sm text-[var(--dash-error)]">{error}</p>
	{/if}

	<div class="flex flex-wrap items-start gap-6">
		<div class="shrink-0">
			<MediaUpload
				{entityType}
				{entityId}
				field="logo"
				currentUrl={logoUrl}
				label="Logo"
				showHint={false}
				onUpload={(url) => {
					logoUrl = url;
					onChanged?.();
				}}
				onDelete={() => {
					logoUrl = null;
					onChanged?.();
				}}
			/>
		</div>

		<div class="min-w-0 flex-1 space-y-2">
			<span class="block text-sm font-medium text-[var(--dash-text)]">Screenshots</span>
			<div class="flex flex-wrap items-start gap-3">
				{#if gallery.length > 0}
					<div
						class="flex flex-wrap gap-3"
						use:dragHandleZone={{
							items: gallery,
							flipDurationMs: flipMs,
							type: `gallery-${entityType}-${entityId}`,
							dragDisabled: busy,
							dropTargetStyle: {}
						}}
						onconsider={handleConsider}
						onfinalize={handleFinalize}
					>
						{#each gallery as tile, i (tile.id)}
							<figure animate:flip={{ duration: flipMs }} class="group relative m-0">
								<button
									type="button"
									onclick={() => (previewIndex = i)}
									class="block cursor-zoom-in rounded-lg"
									title="View full size"
								>
									<img
										src={tile.url}
										alt={tile.alt || `Screenshot ${i + 1}`}
										class="h-28 w-44 rounded-lg border-2 object-cover {i === 0
											? 'border-[var(--dash-primary)]'
											: 'border-[var(--dash-border)]'}"
									/>
								</button>
								{#if i === 0}
									<span
										class="absolute top-1.5 left-1.5 rounded bg-[var(--dash-primary)] px-1.5 py-0.5 text-[10px] font-semibold text-white"
									>
										Cover
									</span>
								{/if}
								<span
									use:dragHandle
									class="absolute top-1.5 right-1.5 flex h-6 w-6 cursor-grab touch-none items-center justify-center rounded bg-black/50 text-white opacity-70 transition-opacity group-hover:opacity-100 hover:bg-black/70 focus-visible:opacity-100 active:cursor-grabbing"
									aria-label="Drag screenshot {i + 1} to reorder"
									title="Drag to reorder"
								>
									<FontAwesomeIcon icon={faGripVertical} class="h-3 w-3" />
								</span>
								<figcaption
									class="pointer-events-none absolute inset-x-1.5 bottom-1.5 flex gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
								>
									{#if i > 0}
										<button
											type="button"
											onclick={() => makeCover(tile)}
											disabled={busy}
											class="pointer-events-auto flex h-6 items-center gap-1 rounded bg-black/60 px-1.5 text-[11px] text-white hover:bg-black/80"
										>
											<FontAwesomeIcon icon={faStar} class="h-2.5 w-2.5" />
											Make cover
										</button>
									{/if}
									<button
										type="button"
										onclick={() => remove(tile)}
										disabled={busy}
										class="pointer-events-auto ml-auto flex h-6 w-6 items-center justify-center rounded bg-[var(--dash-error)] text-white hover:opacity-80"
										aria-label="Remove screenshot {i + 1}"
										title="Remove"
									>
										<FontAwesomeIcon icon={faTimes} class="h-3 w-3" />
									</button>
								</figcaption>
							</figure>
						{/each}
					</div>
				{/if}

				<div class="flex flex-col gap-1.5">
					<label
						for={inputId}
						ondrop={handleDrop}
						ondragover={(e) => {
							if (!e.dataTransfer?.types.includes('Files')) return;
							e.preventDefault();
							dragging = true;
						}}
						ondragleave={() => (dragging = false)}
						class="relative flex h-28 w-44 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed text-center transition-colors {dragging
							? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/5'
							: 'border-[var(--dash-border)] hover:border-[var(--dash-primary)]/50'}"
					>
						{#if uploading > 0}
							<Spinner size="w-6 h-6" color="var(--dash-primary)" />
							<span class="mt-1 text-xs text-[var(--dash-text-muted)]">
								{uploading === 1 ? 'Uploading' : `${uploading} to go`}
							</span>
						{:else}
							<FontAwesomeIcon icon={faImage} class="mb-1 h-6 w-6 text-[var(--dash-text-muted)]" />
							<span class="text-xs text-[var(--dash-text-muted)]">
								{gallery.length ? 'Add screenshots' : 'Upload screenshots'}
							</span>
						{/if}
						<input
							id={inputId}
							type="file"
							accept={ACCEPT}
							multiple
							disabled={busy}
							onchange={(e) => {
								const input = e.currentTarget;
								if (input.files) void upload(input.files);
								input.value = '';
							}}
							class="sr-only"
						/>
					</label>
					<button
						type="button"
						onclick={() => (showPicker = true)}
						class="self-start text-xs text-[var(--dash-primary)] hover:underline"
					>
						Choose from library
					</button>
				</div>
			</div>
		</div>
	</div>
</Card>

{#if showPicker}
	<MediaPicker
		title="Add a screenshot"
		kind={PROJECT_IMAGE_SPEC.kind}
		onpick={pick}
		onclose={() => (showPicker = false)}
	/>
{/if}

{#if preview}
	<ImageLightbox
		src={preview.url}
		alt={preview.alt || `Screenshot ${(previewIndex ?? 0) + 1}`}
		position={{ index: previewIndex ?? 0, count: gallery.length }}
		onprev={() => step(-1)}
		onnext={() => step(1)}
		onclose={() => (previewIndex = null)}
	/>
{/if}
