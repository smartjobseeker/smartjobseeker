<script lang="ts">
	// Loading States: the spinner in its sizes, and the live and idle dots.
	import Card from '../../../components/Card.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
</script>

<section>
	<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Loading States</h2>
	<Card padding="responsive">
		<div class="flex flex-wrap items-start gap-8">
			<!-- Custom spinner -->
			<div class="flex flex-col items-center gap-2">
				<Spinner size="w-6 h-6" color="var(--dash-primary)" />
				<span class="text-xs text-[var(--dash-text-muted)]">Spinner (default)</span>
			</div>
			<!-- Small spinner -->
			<div class="flex flex-col items-center gap-2">
				<Spinner size="w-4 h-4" color="var(--dash-primary)" />
				<span class="text-xs text-[var(--dash-text-muted)]">Spinner (small)</span>
			</div>
			<!-- Inline spinner -->
			<div class="flex flex-col items-center gap-2">
				<Spinner size="w-3 h-3" />
				<span class="text-xs text-[var(--dash-text-muted)]">Spinner (inline)</span>
			</div>
			<!-- Spinner in button -->
			<div class="flex flex-col items-center gap-2">
				<button
					type="button"
					disabled
					class="flex cursor-not-allowed items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white opacity-70"
				>
					<Spinner size="w-4 h-4" color="white" />
					<span class="text-sm">Saving...</span>
				</button>
				<span class="text-xs text-[var(--dash-text-muted)]">Button loading</span>
			</div>
			<!-- Muted spinner -->
			<div class="flex flex-col items-center gap-2">
				<Spinner size="w-5 h-5" color="var(--dash-text-muted)" />
				<span class="text-xs text-[var(--dash-text-muted)]">Muted</span>
			</div>
			<!-- Live indicator -->
			<div class="flex flex-col items-center gap-2">
				<span class="relative flex h-3 w-3">
					<span
						class="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75"
					></span>
					<span class="relative inline-flex h-3 w-3 rounded-full bg-green-500"></span>
				</span>
				<span class="text-xs text-[var(--dash-text-muted)]">Live indicator</span>
			</div>
			<!-- Idle indicator -->
			<div class="flex flex-col items-center gap-2">
				<span class="relative flex h-3 w-3">
					<span class="relative inline-flex h-3 w-3 rounded-full bg-gray-400"></span>
				</span>
				<span class="text-xs text-[var(--dash-text-muted)]">Idle indicator</span>
			</div>
			<!-- Active (no ping) -->
			<div class="flex flex-col items-center gap-2">
				<span class="relative flex h-3 w-3">
					<span class="relative inline-flex h-3 w-3 rounded-full bg-yellow-500"></span>
				</span>
				<span class="text-xs text-[var(--dash-text-muted)]">Active (waiting)</span>
			</div>
		</div>

		<!-- Inline usage examples -->
		<div class="mt-6 space-y-3 border-t border-[var(--dash-border)] pt-4">
			<h3 class="text-sm font-medium text-[var(--dash-text)]">Usage</h3>
			<div
				class="overflow-x-auto rounded bg-[var(--dash-bg)] p-3 font-mono text-xs text-[var(--dash-text-secondary)]"
			>
				&lt;Spinner size="w-6 h-6" color="var(--dash-primary)" /&gt;
			</div>
			<div
				class="overflow-x-auto rounded bg-[var(--dash-bg)] p-3 font-mono text-xs text-[var(--dash-text-secondary)]"
			>
				&lt;Spinner size="w-4 h-4" color="white" /&gt; &lt;!-- in buttons --&gt;
			</div>
			<div
				class="overflow-x-auto rounded bg-[var(--dash-bg)] p-3 font-mono text-xs text-[var(--dash-text-secondary)]"
			>
				&lt;Spinner /&gt; &lt;!-- inherits text color, w-4 h-4 default --&gt;
			</div>
		</div>
	</Card>
</section>
