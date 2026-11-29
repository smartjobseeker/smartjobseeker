<script lang="ts">
	/*
	 * Every image, icon and film that represents the product, in one place.
	 *
	 * Files under static/ are listed by hand: there are few of them and each
	 * needs a word on where it came from. Two kinds are copies, because their
	 * originals live outside this repo:
	 *   - brand/app-icon*.png from the desktop app (src-tauri/icons, icons-beta);
	 *   - brand/promo-poster.jpg from the media host, which serves the film.
	 * The film itself is not embedded: the app's Content-Security-Policy allows
	 * media from its own origin only, so the poster links out to the watch page.
	 */
	import { asset } from '$app/paths';
	import type { AssetPath } from '$app/types';
	import Card from '../../../components/Card.svelte';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import DownloadButton from '../DownloadButton.svelte';

	type Item = {
		file: AssetPath;
		label: string;
		size: string;
		note?: string;
		/** Background behind the preview, for assets drawn in white. */
		dark?: boolean;
	};

	const screenshots: Item[] = [
		{ file: 'images/screenshots/overview.png', label: 'Overview', size: '2600 × 1600' },
		{ file: 'images/screenshots/job-import.png', label: 'Job import', size: '2600 × 1600' }
	];

	const promo: Item[] = [
		{
			file: 'images/banner.png',
			label: 'Banner',
			size: '801 × 384',
			note: 'Logo, name, tagline and the hunting question.'
		}
	];

	const appIcons: Item[] = [
		{
			file: 'brand/app-icon.png',
			label: 'Desktop app',
			size: '512 × 512',
			note: 'White on transparent.',
			dark: true
		},
		{ file: 'brand/app-icon-beta.png', label: 'Desktop app, beta', size: '512 × 512' }
	];

	const favicons: Item[] = [
		{
			file: 'favicon.svg',
			label: 'Favicon',
			size: 'SVG',
			note: 'Dark stroke in a light browser theme, white in a dark one. /favicon.ico redirects here.'
		}
	];

	const MEDIA_HOST = 'https://media.smartjobseeker.com';
	const PROMO_FILM = 'smart-job-seeker.mp4';
</script>

{#snippet tile(item: Item, wide = false)}
	<figure class="flex flex-col gap-2">
		<a
			href={asset(item.file)}
			target="_blank"
			class="flex items-center justify-center overflow-hidden rounded-lg border border-[var(--dash-border)] {item.dark
				? 'bg-[var(--dash-chrome)]'
				: 'bg-[var(--dash-bg)]'} {wide ? 'aspect-[13/8] w-full' : 'h-32 w-32 p-4'}"
		>
			<img
				src={asset(item.file)}
				alt={item.label}
				loading="lazy"
				class={wide ? 'h-full w-full object-contain' : 'max-h-full max-w-full'}
			/>
		</a>
		<figcaption class="text-xs">
			<div class="font-medium text-[var(--dash-text)]">{item.label}</div>
			<div class="font-mono text-[var(--dash-text-muted)]">/{item.file} · {item.size}</div>
			{#if item.note}
				<div class="mt-0.5 text-[var(--dash-text-secondary)]">{item.note}</div>
			{/if}
			<div class="mt-2"><DownloadButton href={asset(item.file)} /></div>
		</figcaption>
	</figure>
{/snippet}

<div class="space-y-8">
	<section>
		<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Screenshots</h2>
		<Card padding="responsive">
			<div class="grid gap-6 sm:grid-cols-2">
				{#each screenshots as item (item.file)}
					{@render tile(item, true)}
				{/each}
			</div>
		</Card>
	</section>

	<section>
		<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Promotional</h2>
		<div class="space-y-3">
			<Card padding="responsive">
				<h3 class="mb-4 text-sm font-medium text-[var(--dash-text)]">Promo film</h3>
				<div class="grid gap-6 sm:grid-cols-2">
					<figure class="flex flex-col gap-2">
						<ExternalLink
							href="{MEDIA_HOST}/w/{PROMO_FILM}"
							class="block aspect-video w-full overflow-hidden rounded-lg border border-[var(--dash-border)]"
						>
							<img
								src={asset('brand/promo-poster.jpg')}
								alt="Promo film poster"
								loading="lazy"
								class="h-full w-full object-cover"
							/>
						</ExternalLink>
						<figcaption class="text-xs">
							<div class="font-medium text-[var(--dash-text)]">smart-job-seeker.mp4</div>
							<div class="font-mono text-[var(--dash-text-muted)]">
								1920 × 1080 · 30 fps · H.264 + AAC · 12 MB
							</div>
							<div class="mt-0.5 text-[var(--dash-text-secondary)]">
								Hosted on
								<ExternalLink href={MEDIA_HOST} class="dash-link">
									media.smartjobseeker.com
								</ExternalLink>, built from code in <code>sjs-ops/promovideos</code>. Poster copy:
								<code>/brand/promo-poster.jpg</code>.
							</div>
							<div class="mt-2 flex flex-wrap gap-2">
								<DownloadButton href={asset('brand/promo-poster.jpg')} label="Poster" />
								<ExternalLink
									href="{MEDIA_HOST}/w/{PROMO_FILM}"
									class="inline-flex items-center rounded-lg border border-[var(--dash-border)] px-2.5 py-1 text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
								>
									Film: watch or download
								</ExternalLink>
							</div>
						</figcaption>
					</figure>
				</div>
			</Card>
			<Card padding="responsive">
				<div class="flex flex-wrap gap-6">
					{#each promo as item (item.file)}
						<div class="w-full max-w-md">{@render tile(item, true)}</div>
					{/each}
				</div>
			</Card>
		</div>
	</section>

	<section>
		<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">App icons</h2>
		<Card padding="responsive">
			<div class="flex flex-wrap gap-8">
				{#each appIcons as item (item.file)}
					<div class="w-56">{@render tile(item)}</div>
				{/each}
			</div>
			<p class="mt-4 text-xs text-[var(--dash-text-muted)]">
				Copies of <code>src-tauri/icons/icon.png</code> and <code>icons-beta/icon.png</code> in the desktop
				repo, which also holds every platform size (.ico, .icns, Windows Store tiles). Copy again when
				those change.
			</p>
		</Card>
	</section>

	<section>
		<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Favicons</h2>
		<Card padding="responsive">
			<div class="flex flex-wrap gap-8">
				{#each favicons as item (item.file)}
					<div class="w-64">{@render tile(item)}</div>
				{/each}
			</div>
		</Card>
	</section>

	<section>
		<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Still missing</h2>
		<Card padding="responsive">
			<ul class="list-disc space-y-1 pl-5 text-sm text-[var(--dash-text-secondary)]">
				<li>A social card (og:image) for the app's own pages.</li>
				<li>Install screenshots per OS for the Devices page.</li>
			</ul>
		</Card>
	</section>
</div>
