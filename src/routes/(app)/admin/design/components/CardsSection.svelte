<script lang="ts">
	// Cards, in their paddings and with a status or an action.
	import Card from '../../../components/Card.svelte';
</script>

<section>
	<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Cards</h2>
	<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
		<Card padding="responsive">
			<h3 class="mb-1 text-sm font-medium text-[var(--dash-text)]">Default Card</h3>
			<p class="text-xs text-[var(--dash-text-secondary)]">
				padding="responsive" — p-4 on mobile, p-6 on desktop
			</p>
		</Card>
		<Card padding="sm">
			<h3 class="mb-1 text-sm font-medium text-[var(--dash-text)]">Small Card</h3>
			<p class="text-xs text-[var(--dash-text-secondary)]">padding="sm" — p-3</p>
		</Card>
		<Card padding="responsive">
			<div class="flex items-center gap-3">
				<span class="relative flex h-3 w-3">
					<span
						class="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75"
					></span>
					<span class="relative inline-flex h-3 w-3 rounded-full bg-green-500"></span>
				</span>
				<span class="text-sm font-medium text-[var(--dash-success)]">Card with status</span>
			</div>
		</Card>
		<Card padding="responsive">
			<div class="flex items-center justify-between">
				<h3 class="text-sm font-medium text-[var(--dash-text)]">Card with action</h3>
				<button type="button" class="text-xs text-[var(--dash-primary)] hover:underline">
					View all
				</button>
			</div>
		</Card>
	</div>
</section>
