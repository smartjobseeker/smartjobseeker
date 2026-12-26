<script lang="ts">
	// Copy Button: its variants and how to use it.
	import Card from '../../../components/Card.svelte';
	import CopyButton from '../../../components/CopyButton.svelte';
</script>

<section>
	<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Copy Button</h2>
	<Card padding="responsive">
		<p class="mb-4 text-xs text-[var(--dash-text-secondary)]">
			Copies text to clipboard with visual feedback (icon swaps to checkmark for 2 seconds).
			Supports icon-only and labeled variants, in two sizes.
		</p>

		<div class="space-y-5">
			<div>
				<p class="mb-3 text-xs font-medium text-[var(--dash-text-secondary)]">Variants</p>
				<div class="flex flex-wrap items-center gap-6">
					<div class="flex flex-col items-center gap-2">
						<CopyButton text="hello world" />
						<span class="text-xs text-[var(--dash-text-muted)]">Icon only (md)</span>
					</div>
					<div class="flex flex-col items-center gap-2">
						<CopyButton text="hello world" size="sm" />
						<span class="text-xs text-[var(--dash-text-muted)]">Icon only (sm)</span>
					</div>
					<div class="flex flex-col items-center gap-2">
						<CopyButton text="hello world" label="Copy" />
						<span class="text-xs text-[var(--dash-text-muted)]">With label (md)</span>
					</div>
					<div class="flex flex-col items-center gap-2">
						<CopyButton text="hello world" label="Copy" size="sm" />
						<span class="text-xs text-[var(--dash-text-muted)]">With label (sm)</span>
					</div>
					<div class="flex flex-col items-center gap-2">
						<CopyButton text="hello world" label="Copy" size="sm" bordered />
						<span class="text-xs text-[var(--dash-text-muted)]">Bordered (sm)</span>
					</div>
				</div>
			</div>

			<div>
				<p class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">Inline example</p>
				<div class="flex items-center gap-2">
					<code
						class="rounded bg-[var(--dash-bg)] px-2 py-1 font-mono text-xs text-[var(--dash-text-secondary)]"
					>
						sk_live_abc123xyz
					</code>
					<CopyButton text="sk_live_abc123xyz" />
				</div>
			</div>

			<div class="border-t border-[var(--dash-border)] pt-4">
				<h3 class="mb-2 text-sm font-medium text-[var(--dash-text)]">Usage</h3>
				<pre
					class="overflow-x-auto rounded-md border border-[var(--dash-border)] bg-[var(--dash-bg)] p-3 text-xs"><code
						>{`import CopyButton from "../../components/CopyButton.svelte";

<!-- Icon only -->
<CopyButton text="value to copy" />

<!-- With label -->
<CopyButton text="value to copy" label="Copy" />

<!-- Small size -->
<CopyButton text="value to copy" size="sm" />

<!-- Custom tooltip, for when the label alone doesn't say what gets copied -->
<CopyButton text="42" label="#42" title="Conversation ID" />`}</code
					></pre>
			</div>
		</div>
	</Card>
</section>
