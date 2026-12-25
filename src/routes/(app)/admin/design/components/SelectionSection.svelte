<script lang="ts">
	// Selection Controls: the segmented control, and chips for one choice or several.
	import { SvelteSet } from 'svelte/reactivity';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';

	// Selection control demo state
	let segmentedValue = $state('option_b');
	let chipValue = $state('cover_letter');

	const segmentedOptions = [
		{ value: 'option_a', label: 'Option A' },
		{ value: 'option_b', label: 'Option B' },
		{ value: 'option_c', label: 'Option C' }
	];

	const chipOptions = [
		{ value: 'cover_letter', label: 'Cover Letter' },
		{ value: 'follow_up', label: 'Follow-up' },
		{ value: 'thank_you', label: 'Thank You' },
		{ value: 'introduction', label: 'Introduction' }
	];

	const checkboxValues = new SvelteSet<string>(['frontend', 'typescript']);

	const checkboxOptions = [
		{ value: 'frontend', label: 'Frontend' },
		{ value: 'backend', label: 'Backend' },
		{ value: 'typescript', label: 'TypeScript' },
		{ value: 'python', label: 'Python' },
		{ value: 'devops', label: 'DevOps' },
		{ value: 'databases', label: 'Databases' }
	];

	function toggleCheckbox(value: string) {
		if (checkboxValues.has(value)) {
			checkboxValues.delete(value);
		} else {
			checkboxValues.add(value);
		}
	}
</script>

<section>
	<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">Selection Controls</h2>
	<div class="space-y-3">
		<!-- Segmented Control -->
		<Card padding="responsive">
			<h3 class="mb-3 text-sm font-medium text-[var(--dash-text)]">Segmented Control</h3>
			<p class="mb-4 text-xs text-[var(--dash-text-secondary)]">
				Best for 2–4 short options. All options visible at once. Not suitable for long labels or
				many items — will overflow on mobile.
			</p>
			<div class="inline-flex overflow-hidden rounded-lg border border-[var(--dash-border)]">
				{#each segmentedOptions as opt, i (opt.value)}
					<button
						type="button"
						onclick={() => (segmentedValue = opt.value)}
						class="px-3 py-2 text-sm transition-colors {segmentedValue === opt.value
							? 'bg-[var(--dash-primary)]/10 font-medium text-[var(--dash-primary)]'
							: 'text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)]'} {i > 0
							? 'border-l border-[var(--dash-border)]'
							: ''}"
					>
						{opt.label}
					</button>
				{/each}
			</div>
			<p class="mt-3 text-xs text-[var(--dash-text-muted)]">
				Selected: <code class="text-[var(--dash-primary)]">{segmentedValue}</code>
			</p>
		</Card>

		<!-- Chip / Pill Selector -->
		<Card padding="responsive">
			<h3 class="mb-3 text-sm font-medium text-[var(--dash-text)]">Chip Selector</h3>
			<p class="mb-4 text-xs text-[var(--dash-text-secondary)]">
				Best for any number of options, including long labels. Wraps naturally on mobile. Radio dot
				makes it clearly a selection control, not an action button.
			</p>
			<div class="flex flex-wrap gap-2">
				{#each chipOptions as opt (opt.value)}
					<button
						type="button"
						onclick={() => (chipValue = opt.value)}
						class="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors {chipValue ===
						opt.value
							? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
							: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:border-[var(--dash-text-muted)]'}"
					>
						<span
							class="flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded-full border {chipValue ===
							opt.value
								? 'border-[var(--dash-primary)]'
								: 'border-[var(--dash-border)]'}"
						>
							{#if chipValue === opt.value}
								<span class="h-2 w-2 rounded-full bg-[var(--dash-primary)]"></span>
							{/if}
						</span>
						{opt.label}
					</button>
				{/each}
			</div>
			<p class="mt-3 text-xs text-[var(--dash-text-muted)]">
				Selected: <code class="text-[var(--dash-primary)]">{chipValue}</code>
			</p>
		</Card>

		<!-- Checkbox Chips -->
		<Card padding="responsive">
			<h3 class="mb-3 text-sm font-medium text-[var(--dash-text)]">
				Checkbox Chips (Multi-select)
			</h3>
			<p class="mb-4 text-xs text-[var(--dash-text-secondary)]">
				Same wrapping pill style but for multi-select. Uses a checkmark square instead of a radio
				dot to signal multiple selection.
			</p>
			<div class="flex flex-wrap gap-2">
				{#each checkboxOptions as opt (opt.value)}
					<button
						type="button"
						onclick={() => toggleCheckbox(opt.value)}
						class="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors {checkboxValues.has(
							opt.value
						)
							? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
							: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:border-[var(--dash-text-muted)]'}"
					>
						<span
							class="flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded border {checkboxValues.has(
								opt.value
							)
								? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]'
								: 'border-[var(--dash-border)]'}"
						>
							{#if checkboxValues.has(opt.value)}
								<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5 text-white" />
							{/if}
						</span>
						{opt.label}
					</button>
				{/each}
			</div>
			<p class="mt-3 text-xs text-[var(--dash-text-muted)]">
				Selected: <code class="text-[var(--dash-primary)]">{[...checkboxValues].join(', ')}</code>
			</p>
		</Card>
	</div>
</section>
