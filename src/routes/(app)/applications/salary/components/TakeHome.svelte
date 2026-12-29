<script lang="ts" generics="K extends string">
	/**
	 * What an ask leaves a month, and the lines that lead to it. Each line opens
	 * to how it is calculated, with the setting it runs on as an input.
	 *
	 * Clearing an input changes nothing, and leaving it puts the number the sum
	 * runs on back, so a half-typed value never turns into a 0. A number out of
	 * range counts as the nearest one in it, which is what the server stores.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faChevronRight } from '@fortawesome/free-solid-svg-icons';
	import type { CalculationLine } from '#lib/salary/calculation.ts';
	import CopyAmount from './CopyAmount.svelte';
	import { numberOrNull } from './salary-ui';

	interface Props {
		/** Take-home pay a year, or null without an ask. */
		takeHome: number | null;
		/** What a year brings besides the take-home pay. Amounts of 0 are left out. */
		onTop: { label: string; amount: number }[];
		lines: CalculationLine<K>[];
		currency: string;
		onchange: (setting: K, value: number) => void;
	}

	let { takeHome, onTop, lines, currency, onchange }: Props = $props();
</script>

<div class="mt-4 rounded-lg bg-[var(--dash-bg-inset)] px-4 py-3">
	<div class="flex items-baseline justify-between gap-2">
		<span class="text-sm whitespace-nowrap text-[var(--dash-text-secondary)]">Take-home pay</span>
		<span class="text-right">
			<span class="text-xl font-semibold text-[var(--dash-text)]">
				{#if takeHome == null}–{:else}<CopyAmount amount={takeHome / 12} {currency} />{/if}
			</span>
			<span class="text-xs text-[var(--dash-text-muted)]">a month</span>
			{#if takeHome != null}
				<span class="block text-xs text-[var(--dash-text-muted)]">
					<CopyAmount amount={takeHome} {currency} /> a year
					{#each onTop.filter((part) => part.amount > 0) as part (part.label)}
						<span class="ml-1 inline-block whitespace-nowrap">
							+ <CopyAmount amount={part.amount} {currency} />
							{part.label}
						</span>
					{/each}
				</span>
			{/if}
		</span>
	</div>
	<div class="mt-2 text-xs">
		{#each lines as line (line.key)}
			<details class="group">
				<summary
					class="flex cursor-pointer list-none items-baseline gap-2 py-1 text-[var(--dash-text-muted)] select-none hover:text-[var(--dash-text)] [&::-webkit-details-marker]:hidden"
				>
					<FontAwesomeIcon
						icon={faChevronRight}
						class="h-2 w-2 flex-shrink-0 transition-transform group-open:rotate-90"
					/>
					<span class="min-w-0 flex-1">{line.label}</span>
					<span class="whitespace-nowrap text-[var(--dash-text-secondary)] tabular-nums">
						{#if line.amount == null}–{:else}{line.minus ? '− ' : ''}<CopyAmount
								amount={line.amount}
								{currency}
							/> a year{/if}
					</span>
				</summary>
				<div class="pb-2 pl-4 leading-5 text-[var(--dash-text-secondary)]">
					{#each line.details as detail, i (i)}
						{@const input = detail.input}
						<div class="flex items-baseline justify-between gap-4">
							<p class="min-w-0">
								{detail.before}
								{#if input}
									<input
										type="number"
										min={0}
										max={input.max}
										step={input.step ?? 1}
										value={input.value}
										aria-label={input.name}
										oninput={(e) => {
											const n = numberOrNull(e.currentTarget.value);
											if (n != null)
												onchange(input.setting, Math.min(Math.max(n, 0), input.max ?? Infinity));
										}}
										onblur={(e) => {
											e.currentTarget.value = String(input.value);
										}}
										style:width="calc({Math.max(String(input.value).length, 2)}ch + 0.75rem)"
										class="inline-number"
									/>{detail.after?.startsWith('%') ? '' : ' '}{detail.after}
								{/if}
							</p>
							{#if detail.amount != null}
								<span class="whitespace-nowrap tabular-nums">
									<CopyAmount amount={detail.amount} {currency} />
								</span>
							{/if}
						</div>
					{/each}
				</div>
			</details>
		{/each}
	</div>
</div>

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
