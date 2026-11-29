<script lang="ts">
	import { asset } from '$app/paths';
	import type { AssetPath } from '$app/types';
	import Card from '../../components/Card.svelte';
	import DownloadButton from './DownloadButton.svelte';

	/*
	 * The SVG is the source. The PNGs and JPG are rendered from it by
	 * scripts/render-brand-logos.ts, for upload forms that refuse SVG.
	 */
	const logoFiles: {
		file: AssetPath;
		label: string;
		dark: boolean;
		formats: { file: AssetPath; label: string }[];
	}[] = [
		{
			file: 'brand/logo-indigo.svg',
			label: 'Logo, indigo',
			dark: false,
			formats: [
				{ file: 'brand/logo-indigo.svg', label: 'SVG' },
				{ file: 'brand/logo-indigo-512.png', label: 'PNG 512' },
				{ file: 'brand/logo-indigo-1024.png', label: 'PNG 1024' },
				{ file: 'brand/logo-indigo-1024.jpg', label: 'JPG 1024' }
			]
		},
		{
			file: 'brand/logo-white.svg',
			label: 'Logo, white',
			dark: true,
			formats: [
				{ file: 'brand/logo-white.svg', label: 'SVG' },
				{ file: 'brand/logo-white-512.png', label: 'PNG 512' },
				{ file: 'brand/logo-white-1024.png', label: 'PNG 1024' },
				{ file: 'brand/logo-white-1024.jpg', label: 'JPG 1024' }
			]
		}
	];

	const colorTokens = [
		{
			group: 'Primary',
			tokens: [
				{ name: '--dash-primary', label: 'Primary' },
				{ name: '--dash-primary-hover', label: 'Primary Hover' },
				{ name: '--dash-primary-light', label: 'Primary Light' }
			]
		},
		{
			group: 'Chrome',
			tokens: [
				{ name: '--dash-chrome', label: 'Chrome' },
				{ name: '--dash-chrome-hover', label: 'Chrome Hover' },
				{ name: '--dash-chrome-text', label: 'Chrome Text' }
			]
		},
		{
			group: 'Backgrounds',
			tokens: [
				{ name: '--dash-bg', label: 'Background' },
				{ name: '--dash-bg-inset', label: 'Background Inset' },
				{ name: '--dash-card', label: 'Card' }
			]
		},
		{
			group: 'Borders',
			tokens: [
				{ name: '--dash-border', label: 'Border' },
				{ name: '--dash-border-input', label: 'Input Border' }
			]
		},
		{
			group: 'Text',
			tokens: [
				{ name: '--dash-text', label: 'Text' },
				{ name: '--dash-text-secondary', label: 'Text Secondary' },
				{ name: '--dash-text-muted', label: 'Text Muted' }
			]
		},
		{
			group: 'Semantic',
			tokens: [
				{ name: '--dash-error', label: 'Error' },
				{ name: '--dash-error-light', label: 'Error Light' },
				{ name: '--dash-success', label: 'Success' },
				{ name: '--dash-success-light', label: 'Success Light' },
				{ name: '--dash-warning', label: 'Warning' },
				{ name: '--dash-warning-light', label: 'Warning Light' },
				{ name: '--dash-info', label: 'Info' },
				{ name: '--dash-info-light', label: 'Info Light' },
				{ name: '--dash-purple', label: 'Purple' },
				{ name: '--dash-purple-light', label: 'Purple Light' }
			]
		}
	];
</script>

<div class="space-y-8">
	<!-- Logo -->
	<section>
		<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Logo</h2>

		<!-- Logo with text -->
		<Card padding="responsive" class="mb-3">
			<h3 class="mb-4 text-sm font-medium text-[var(--dash-text)]">Logo with Text</h3>
			<div class="flex flex-wrap gap-6">
				<!-- Light background -->
				<div class="flex flex-col items-center gap-2">
					<div
						class="flex items-center gap-3 rounded-lg border border-[var(--dash-border)] px-6 py-4"
					>
						<svg
							class="h-10 w-10"
							viewBox="0 0 40 40"
							fill="none"
							xmlns="http://www.w3.org/2000/svg"
						>
							<circle cx="16" cy="16" r="12" stroke="#4f46e5" stroke-width="3" fill="none" />
							<line
								x1="25"
								y1="25"
								x2="36"
								y2="36"
								stroke="#4f46e5"
								stroke-width="4"
								stroke-linecap="round"
							/>
							<path
								d="M10 17l4 4 8-8"
								stroke="#4f46e5"
								stroke-width="3"
								stroke-linecap="round"
								stroke-linejoin="round"
								fill="none"
							/>
						</svg>
						<span class="font-semibold tracking-wide text-[var(--dash-text)] uppercase">
							Smart Job Seeker
						</span>
					</div>
					<span class="text-xs text-[var(--dash-text-muted)]">Light background</span>
				</div>
				<!-- Indigo header -->
				<div class="flex flex-col items-center gap-2">
					<div class="flex items-center gap-3 rounded-lg bg-[var(--dash-chrome)] px-6 py-4">
						<svg
							class="h-10 w-10"
							viewBox="0 0 40 40"
							fill="none"
							xmlns="http://www.w3.org/2000/svg"
						>
							<circle cx="16" cy="16" r="12" stroke="#ffffff" stroke-width="3" fill="none" />
							<line
								x1="25"
								y1="25"
								x2="36"
								y2="36"
								stroke="#ffffff"
								stroke-width="4"
								stroke-linecap="round"
							/>
							<path
								d="M10 17l4 4 8-8"
								stroke="#ffffff"
								stroke-width="3"
								stroke-linecap="round"
								stroke-linejoin="round"
								fill="none"
							/>
						</svg>
						<span class="font-semibold tracking-wide text-white uppercase">Smart Job Seeker</span>
					</div>
					<span class="text-xs text-[var(--dash-text-muted)]">Indigo header</span>
				</div>
				<!-- Dark background -->
				<div class="flex flex-col items-center gap-2">
					<div class="flex items-center gap-3 rounded-lg bg-gray-800 px-6 py-4">
						<svg
							class="h-10 w-10"
							viewBox="0 0 40 40"
							fill="none"
							xmlns="http://www.w3.org/2000/svg"
						>
							<circle cx="16" cy="16" r="12" stroke="#ffffff" stroke-width="3" fill="none" />
							<line
								x1="25"
								y1="25"
								x2="36"
								y2="36"
								stroke="#ffffff"
								stroke-width="4"
								stroke-linecap="round"
							/>
							<path
								d="M10 17l4 4 8-8"
								stroke="#ffffff"
								stroke-width="3"
								stroke-linecap="round"
								stroke-linejoin="round"
								fill="none"
							/>
						</svg>
						<span class="font-semibold tracking-wide text-white uppercase">Smart Job Seeker</span>
					</div>
					<span class="text-xs text-[var(--dash-text-muted)]">Dark background</span>
				</div>
			</div>
		</Card>

		<!-- Icon only -->
		<Card padding="responsive" class="mb-3">
			<h3 class="mb-4 text-sm font-medium text-[var(--dash-text)]">Icon Only</h3>
			<div class="flex flex-wrap items-end gap-10">
				<div class="flex flex-col items-center gap-2">
					<svg class="h-16 w-16" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
						<circle cx="16" cy="16" r="12" stroke="#4f46e5" stroke-width="3" fill="none" />
						<line
							x1="25"
							y1="25"
							x2="36"
							y2="36"
							stroke="#4f46e5"
							stroke-width="4"
							stroke-linecap="round"
						/>
						<path
							d="M10 17l4 4 8-8"
							stroke="#4f46e5"
							stroke-width="3"
							stroke-linecap="round"
							stroke-linejoin="round"
							fill="none"
						/>
					</svg>
					<span class="text-xs text-[var(--dash-text-muted)]">64px</span>
				</div>
				<div class="flex flex-col items-center gap-2">
					<svg class="h-12 w-12" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
						<circle cx="16" cy="16" r="12" stroke="#4f46e5" stroke-width="3" fill="none" />
						<line
							x1="25"
							y1="25"
							x2="36"
							y2="36"
							stroke="#4f46e5"
							stroke-width="4"
							stroke-linecap="round"
						/>
						<path
							d="M10 17l4 4 8-8"
							stroke="#4f46e5"
							stroke-width="3"
							stroke-linecap="round"
							stroke-linejoin="round"
							fill="none"
						/>
					</svg>
					<span class="text-xs text-[var(--dash-text-muted)]">48px</span>
				</div>
				<div class="flex flex-col items-center gap-2">
					<svg class="h-9 w-9" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
						<circle cx="16" cy="16" r="12" stroke="#4f46e5" stroke-width="3" fill="none" />
						<line
							x1="25"
							y1="25"
							x2="36"
							y2="36"
							stroke="#4f46e5"
							stroke-width="4"
							stroke-linecap="round"
						/>
						<path
							d="M10 17l4 4 8-8"
							stroke="#4f46e5"
							stroke-width="3"
							stroke-linecap="round"
							stroke-linejoin="round"
							fill="none"
						/>
					</svg>
					<span class="text-xs text-[var(--dash-text-muted)]">36px (header)</span>
				</div>
				<div class="flex flex-col items-center gap-2">
					<svg class="h-7 w-7" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
						<circle cx="16" cy="16" r="12" stroke="#4f46e5" stroke-width="3" fill="none" />
						<line
							x1="25"
							y1="25"
							x2="36"
							y2="36"
							stroke="#4f46e5"
							stroke-width="4"
							stroke-linecap="round"
						/>
						<path
							d="M10 17l4 4 8-8"
							stroke="#4f46e5"
							stroke-width="3"
							stroke-linecap="round"
							stroke-linejoin="round"
							fill="none"
						/>
					</svg>
					<span class="text-xs text-[var(--dash-text-muted)]">28px</span>
				</div>
				<div class="flex flex-col items-center gap-2">
					<svg class="h-4 w-4" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
						<circle cx="16" cy="16" r="12" stroke="#4f46e5" stroke-width="3" fill="none" />
						<line
							x1="25"
							y1="25"
							x2="36"
							y2="36"
							stroke="#4f46e5"
							stroke-width="4"
							stroke-linecap="round"
						/>
						<path
							d="M10 17l4 4 8-8"
							stroke="#4f46e5"
							stroke-width="3"
							stroke-linecap="round"
							stroke-linejoin="round"
							fill="none"
						/>
					</svg>
					<span class="text-xs text-[var(--dash-text-muted)]">16px (favicon)</span>
				</div>
			</div>
		</Card>

		<!-- SVG assets -->
		<Card padding="responsive">
			<h3 class="mb-2 text-sm font-medium text-[var(--dash-text)]">Logo Files</h3>
			<div class="mt-2 flex flex-wrap gap-6">
				{#each logoFiles as logo (logo.file)}
					<div class="flex flex-col items-start gap-2">
						<div
							class="flex h-20 w-20 items-center justify-center rounded-lg border border-[var(--dash-border)] p-3 {logo.dark
								? 'bg-[var(--dash-chrome)]'
								: 'bg-[var(--dash-bg)]'}"
						>
							<img src={asset(logo.file)} alt={logo.label} class="h-full w-full" />
						</div>
						<div class="font-mono text-xs text-[var(--dash-text-muted)]">/{logo.file}</div>
						<div class="flex flex-wrap gap-1.5">
							{#each logo.formats as format (format.file)}
								<DownloadButton href={asset(format.file)} label={format.label} />
							{/each}
						</div>
					</div>
				{/each}
			</div>
			<p class="mt-3 text-xs text-[var(--dash-text-muted)]">
				The icon only, with its colour written into the file (indigo #4f46e5, or white). PNGs are
				transparent, sized in pixels; the JPGs are filled squares (white behind indigo, indigo
				behind white) with a margin, for forms that crop to a circle. The lockup with the name
				exists only as markup above; the banner on the Media tab has it as an image.
			</p>
		</Card>
	</section>

	<!-- Color Tokens -->
	<section>
		<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Color Tokens</h2>
		<div class="space-y-3">
			{#each colorTokens as group (group.group)}
				<Card padding="responsive">
					<h3 class="mb-3 text-sm font-medium text-[var(--dash-text)]">{group.group}</h3>
					<div class="flex flex-wrap gap-3">
						{#each group.tokens as token (token.name)}
							<div class="flex items-center gap-2">
								<div
									class="h-8 w-8 rounded border border-[var(--dash-border)]"
									style="background: var({token.name})"
								></div>
								<div>
									<div class="text-xs font-medium text-[var(--dash-text)]">{token.label}</div>
									<div class="font-mono text-xs text-[var(--dash-text-muted)]">{token.name}</div>
								</div>
							</div>
						{/each}
					</div>
				</Card>
			{/each}
		</div>
	</section>

	<!-- Typography -->
	<section>
		<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Typography</h2>
		<Card padding="responsive">
			<div class="space-y-3">
				<div>
					<h1 class="text-2xl font-bold text-[var(--dash-text)]">Page Title (text-2xl bold)</h1>
				</div>
				<div>
					<h2 class="text-lg font-semibold text-[var(--dash-text)]">
						Section Title (text-lg semibold)
					</h2>
				</div>
				<div>
					<h3 class="text-sm font-medium text-[var(--dash-text)]">Card Title (text-sm medium)</h3>
				</div>
				<div>
					<p class="text-sm text-[var(--dash-text)]">Body text (text-sm)</p>
				</div>
				<div>
					<p class="text-sm text-[var(--dash-text-secondary)]">
						Secondary text (text-sm, --dash-text-secondary)
					</p>
				</div>
				<div>
					<p class="text-xs text-[var(--dash-text-muted)]">
						Muted / caption text (text-xs, --dash-text-muted)
					</p>
				</div>
				<div>
					<code
						class="rounded bg-[var(--dash-bg)] px-1.5 py-0.5 text-xs text-[var(--dash-primary)]"
					>
						Inline code
					</code>
				</div>
			</div>
			<p class="mt-4 text-xs text-[var(--dash-text-muted)]">
				Font: Noto Sans (300–700). All text uses CSS variable colors.
			</p>
		</Card>
	</section>
</div>
