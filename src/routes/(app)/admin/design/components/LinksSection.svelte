<script lang="ts">
	// Links: pills to pages outside the app, and links in body text.
	import { resolve } from '$app/paths';
	import Card from '../../../components/Card.svelte';
</script>

<section>
	<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Links</h2>
	<Card padding="responsive">
		<div class="space-y-4">
			<div>
				<h3 class="mb-3 text-sm font-medium text-[var(--dash-text)]">External Link Pills</h3>
				<p class="mb-3 text-xs text-[var(--dash-text-secondary)]">
					Use <code class="rounded bg-[var(--dash-bg)] px-1 py-0.5 text-[var(--dash-primary)]">
						.dash-link-ext
					</code> for prominent action links that open externally (previews, exports, documents).
				</p>
				<div class="flex flex-wrap gap-2">
					<a href={resolve('/(app)/profile/resume')} class="dash-link-ext">Resume</a>
					<a href={resolve('/(app)/profile/resume')} class="dash-link-ext">Resume PDF</a>
					<a href={resolve('/(app)/profile/resume')} class="dash-link-ext">CV</a>
					<a href={resolve('/(app)/profile/resume')} class="dash-link-ext">CV PDF</a>
				</div>
			</div>
			<div>
				<h3 class="mb-3 text-sm font-medium text-[var(--dash-text)]">Inline Text Link</h3>
				<p class="mb-3 text-xs text-[var(--dash-text-secondary)]">
					For links within body text, use <code
						class="rounded bg-[var(--dash-bg)] px-1 py-0.5 text-[var(--dash-primary)]"
					>
						text-[var(--dash-primary)] hover:underline
					</code>.
				</p>
				<p class="text-sm text-[var(--dash-text)]">
					For trackable links with view limits, use <a
						href={resolve('/(app)/profile/share')}
						class="text-[var(--dash-primary)] hover:underline"
					>
						Private Links
					</a>.
				</p>
			</div>
		</div>

		<div class="mt-6 space-y-3 border-t border-[var(--dash-border)] pt-4">
			<h3 class="text-sm font-medium text-[var(--dash-text)]">Usage</h3>
			<div
				class="overflow-x-auto rounded bg-[var(--dash-bg)] p-3 font-mono text-xs text-[var(--dash-text-secondary)]"
			>
				&lt;a href="..." target="_blank" class="dash-link-ext"&gt;Resume PDF&lt;/a&gt;
			</div>
		</div>
	</Card>
</section>
