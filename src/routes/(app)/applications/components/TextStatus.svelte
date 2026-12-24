<script lang="ts">
	/** Where a letter or an answer stands: a draft, final, or sent. */
	import type { TextStatus } from '#lib/texts/text-marks.ts';

	let { status }: { status: Exclude<TextStatus, 'empty'> } = $props();

	const LOOK = {
		draft: { label: 'Draft', class: 'bg-[var(--dash-bg)] text-[var(--dash-text-muted)]' },
		final: {
			label: 'Final',
			class: 'bg-[var(--dash-success-light)] text-[var(--dash-success)]'
		},
		sent: {
			label: 'Sent',
			class: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
		}
	};
</script>

<span
	class="inline-block rounded-full px-2 py-0.5 align-middle text-xs font-normal {LOOK[status]
		.class}"
>
	{LOOK[status].label}
</span>
