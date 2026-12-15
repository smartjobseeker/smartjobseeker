<script lang="ts">
	/**
	 * A project's pictures for the site: its logo, an image and a banner. Shared
	 * by side projects and a role's projects, which have the same three slots
	 * (`ENTITY_MEDIA_SLOTS`).
	 *
	 * Each upload goes to the media library and shows in its slot at once;
	 * `onChanged` is for a page that shows a picture outside this card too, such
	 * as a header with the logo in it.
	 */
	import MediaUpload from '#lib/components/MediaUpload.svelte';
	import Card from '../../components/Card.svelte';

	interface Props {
		entityType: 'side_project' | 'work_experience_project';
		entityId: number;
		logoUrl: string | null;
		imageUrl: string | null;
		bannerUrl: string | null;
		/** Where the logo goes when there is one, in the sentence under the title. */
		logoNote: string;
		onChanged?: () => void;
	}

	let {
		entityType,
		entityId,
		logoUrl = $bindable(),
		imageUrl = $bindable(),
		bannerUrl = $bindable(),
		logoNote,
		onChanged
	}: Props = $props();
</script>

<Card padding="lg">
	<h2 class="mb-2 text-lg font-semibold text-[var(--dash-text)]">Portfolio Images</h2>
	<p class="mb-4 text-sm text-[var(--dash-text-secondary)]">
		These images are used for your portfolio display. They are not required for job search or
		scoring. {logoNote}
	</p>
	<div class="flex flex-wrap gap-6">
		<div class="max-w-xs">
			<MediaUpload
				{entityType}
				{entityId}
				field="logo"
				currentUrl={logoUrl}
				label="Project Logo"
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
		<div class="max-w-xs">
			<MediaUpload
				{entityType}
				{entityId}
				field="image"
				currentUrl={imageUrl}
				label="Project Image"
				showHint={false}
				onUpload={(url) => {
					imageUrl = url;
					onChanged?.();
				}}
				onDelete={() => {
					imageUrl = null;
					onChanged?.();
				}}
			/>
		</div>
		<div class="flex-1">
			<MediaUpload
				{entityType}
				{entityId}
				field="banner"
				currentUrl={bannerUrl}
				label="Project Banner"
				showHint={false}
				onUpload={(url) => (bannerUrl = url)}
				onDelete={() => (bannerUrl = null)}
			/>
		</div>
	</div>
	<p class="mt-3 text-xs text-[var(--dash-text-secondary)]">JPEG, PNG, WebP, or GIF. Max 5MB.</p>
</Card>
