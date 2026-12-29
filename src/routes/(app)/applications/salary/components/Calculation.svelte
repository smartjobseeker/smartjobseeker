<script lang="ts">
	/** The sum behind the take-home figure, step by step. Closed until asked for. */
	import type { CalculationStep } from '#lib/salary/calculation.ts';

	interface Props {
		steps: CalculationStep[];
		money: (n: number) => string;
	}

	let { steps, money }: Props = $props();
</script>

<details class="mt-3">
	<summary
		class="cursor-pointer text-sm text-[var(--dash-text-secondary)] select-none hover:text-[var(--dash-text)]"
	>
		How this is calculated
	</summary>
	<table class="mt-3 w-full text-xs">
		<caption class="sr-only">The calculation for one year</caption>
		<tbody>
			{#each steps as step, i (i)}
				{@const total = step.sign === '='}
				<tr
					class={total
						? 'border-t border-[var(--dash-border)] font-medium text-[var(--dash-text)] first:border-t-0'
						: 'text-[var(--dash-text-secondary)]'}
				>
					<th scope="row" class="py-1 pr-4 text-left {total ? 'font-medium' : 'font-normal'}">
						{step.label}
						{#if step.how}
							<span class="block font-normal text-[var(--dash-text-muted)]">{step.how}</span>
						{/if}
					</th>
					<td class="py-1 text-right align-top whitespace-nowrap tabular-nums">
						{step.sign === '-' ? '− ' : step.sign === '+' ? '+ ' : ''}{money(step.amount)}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
	<p class="mt-2 text-xs text-[var(--dash-text-muted)]">
		Amounts are for a year. The take-home a month is a twelfth of the year's. What you keep is what
		the comparison with the other kind of work uses.
	</p>
</details>
