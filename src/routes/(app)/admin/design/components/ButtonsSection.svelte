<script lang="ts">
	// Buttons, with and without an icon, and badges.
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faPlus } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
</script>

<section>
	<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Buttons</h2>
	<Card padding="responsive">
		<div class="flex flex-wrap items-center gap-3">
			<button
				type="button"
				class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
			>
				Primary
			</button>
			<button
				type="button"
				class="rounded-lg border border-[var(--dash-border)] px-4 py-2 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
			>
				Secondary
			</button>
			<button
				type="button"
				class="rounded-lg bg-[var(--dash-error)] px-4 py-2 text-sm text-white transition-colors hover:opacity-90"
			>
				Danger
			</button>
			<button
				type="button"
				class="rounded-lg bg-[var(--dash-success)] px-4 py-2 text-sm text-white transition-colors hover:opacity-90"
			>
				Success
			</button>
			<button type="button" class="text-sm text-[var(--dash-primary)] hover:underline">
				Text Link
			</button>
			<button
				type="button"
				disabled
				class="cursor-not-allowed rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white opacity-50"
			>
				Disabled
			</button>
		</div>

		<div class="mt-4 flex flex-wrap items-center gap-3">
			<button
				type="button"
				class="flex items-center gap-2 rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
			>
				<FontAwesomeIcon icon={faPlus} class="h-4 w-4" />
				With Icon
			</button>
			<button
				type="button"
				class="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--dash-primary)] text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
			>
				<FontAwesomeIcon icon={faPlus} class="h-5 w-5" />
			</button>
			<span
				class="rounded-full bg-[var(--dash-primary)]/10 px-2 py-1 text-xs text-[var(--dash-primary)]"
			>
				Badge
			</span>
			<span
				class="rounded-full bg-[var(--dash-success-light)] px-2 py-1 text-xs text-[var(--dash-success)]"
			>
				Success badge
			</span>
			<span
				class="rounded-full bg-[var(--dash-error-light)] px-2 py-1 text-xs text-[var(--dash-error)]"
			>
				Error badge
			</span>
			<span
				class="rounded-full bg-[var(--dash-warning-light)] px-2 py-1 text-xs text-[var(--dash-warning)]"
			>
				Warning badge
			</span>
		</div>
	</Card>
</section>
