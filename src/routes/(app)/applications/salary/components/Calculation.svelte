<script lang="ts" generics="K extends string">
	/**
	 * The sum behind the take-home figure, step by step, with the settings it
	 * runs on as inputs in their own lines. Closed until asked for.
	 *
	 * Clearing an input changes nothing, and leaving it blank puts the number
	 * back, so a half-typed value never turns into a 0 the sum then runs on.
	 */
	import type { CalculationStep } from '#lib/salary/calculation.ts';
	import { numberOrNull } from './salary-ui';

	interface Props {
		steps: CalculationStep<K>[];
		/** The settings in short, readable while this is closed. */
		summary: string;
		money: (n: number) => string;
		onchange: (setting: K, value: number) => void;
	}

	let { steps, summary, money, onchange }: Props = $props();
	const SIGNS = { '+': '+ ', '-': '− ', '=': '' };
</script>

<details class="mt-4">
	<summary
		class="cursor-pointer text-sm text-[var(--dash-text-secondary)] select-none hover:text-[var(--dash-text)]"
	>
		See and adjust the calculation
		<span class="ml-1 text-xs text-[var(--dash-text-muted)]">{summary}</span>
	</summary>
	<table class="mt-3 w-full text-sm">
		<caption class="sr-only">The calculation for one year</caption>
		<tbody>
			{#each steps as step (step.sign + step.label)}
				{@const total = step.sign === '='}
				{@const input = step.input}
				<tr
					class={total
						? 'border-t border-[var(--dash-border)] text-[var(--dash-text)] first:border-t-0'
						: 'text-[var(--dash-text-secondary)]'}
				>
					<th scope="row" class="py-1 pr-4 text-left {total ? 'font-medium' : 'font-normal'}">
						{step.label}
						{#if step.how || input}
							<span class="block text-xs leading-5 font-normal text-[var(--dash-text-muted)]">
								{step.how}
								{#if input}
									<!-- No space before a "%", one before a word. -->
									<input
										type="number"
										min={0}
										max={input.max}
										step={input.step ?? 1}
										value={input.value}
										aria-label="{step.label}, {input.unit}"
										oninput={(e) => {
											const n = numberOrNull(e.currentTarget.value);
											if (n != null) onchange(input.setting, n);
										}}
										onblur={(e) => {
											if (numberOrNull(e.currentTarget.value) == null)
												e.currentTarget.value = String(input.value);
										}}
										style:width="calc({Math.max(String(input.value).length, 2)}ch + 0.75rem)"
										class="inline-number"
									/>{input.unit.startsWith('%') ? '' : ' '}{input.unit}{step.hint
										? ` · ${step.hint}`
										: ''}
								{/if}
							</span>
						{/if}
					</th>
					<td
						class="py-1 text-right align-top whitespace-nowrap tabular-nums {total
							? 'font-medium'
							: ''}"
					>
						{step.amount == null ? '–' : SIGNS[step.sign] + money(step.amount)}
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

<style>
	/* Part of the sentence it stands in: its text size, as wide as its number. */
	.inline-number {
		box-sizing: border-box;
		padding: 0 0.3rem;
		margin-right: 0.125rem;
		border: 1px solid var(--dash-border-input);
		border-radius: 0.25rem;
		background: var(--dash-card);
		color: var(--dash-text);
		font: inherit;
		font-variant-numeric: tabular-nums;
		line-height: 1.125rem;
		text-align: center;
		appearance: textfield;
	}
	.inline-number::-webkit-inner-spin-button,
	.inline-number::-webkit-outer-spin-button {
		appearance: none;
		margin: 0;
	}
	.inline-number:focus {
		border-color: var(--dash-primary);
		outline: 1px solid var(--dash-primary);
	}
</style>
