<script lang="ts">
	/** Resume or CV: what gets tailored, and what the links open. */
	import type { DocType } from '#lib/utils/profile-doc-url.ts';
	import type { DocumentChoice } from './document-choice.svelte.ts';

	let { choice }: { choice: DocumentChoice } = $props();

	const DOC_TYPES: { value: DocType; label: string }[] = [
		{ value: 'resume', label: 'Resume' },
		{ value: 'cv', label: 'CV' }
	];
</script>

<div class="mb-4 inline-flex overflow-hidden rounded-lg border border-[var(--dash-border)]">
	{#each DOC_TYPES as opt, i (opt.value)}
		<button
			type="button"
			aria-pressed={choice.docType === opt.value}
			onclick={() => {
				choice.docType = opt.value;
			}}
			class="px-3 py-1.5 text-sm transition-colors {choice.docType === opt.value
				? 'bg-[var(--dash-primary)]/10 font-medium text-[var(--dash-primary)]'
				: 'text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)]'} {i > 0
				? 'border-l border-[var(--dash-border)]'
				: ''}"
		>
			{opt.label}
		</button>
	{/each}
</div>
