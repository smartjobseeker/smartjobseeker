<script lang="ts">
	// Progress Bars, under way and complete.
	import Card from '../../../components/Card.svelte';
</script>

<section>
	<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Progress Bars</h2>
	<Card padding="responsive">
		<div class="space-y-4">
			<div>
				<div class="mb-1 flex items-center justify-between">
					<span class="text-xs text-[var(--dash-text-secondary)]">In progress (65%)</span>
				</div>
				<div class="h-1.5 w-full overflow-hidden rounded-full bg-[var(--dash-bg)]">
					<div
						class="h-full rounded-full bg-[var(--dash-primary)] transition-all duration-500"
						style="width: 65%"
					></div>
				</div>
			</div>
			<div>
				<div class="mb-1 flex items-center justify-between">
					<span class="text-xs text-[var(--dash-text-secondary)]">Complete (100%)</span>
				</div>
				<div class="h-1.5 w-full overflow-hidden rounded-full bg-[var(--dash-bg)]">
					<div
						class="h-full rounded-full bg-[var(--dash-success)] transition-all duration-500"
						style="width: 100%"
					></div>
				</div>
			</div>
		</div>
	</Card>
</section>
