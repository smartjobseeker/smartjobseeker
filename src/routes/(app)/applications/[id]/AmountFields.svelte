<script lang="ts">
	/** An amount, its currency and what it is per, as one row of a form. */
	let {
		names,
		amount = $bindable(),
		currency = $bindable(),
		period = $bindable()
	}: {
		/** The names the form submits them under. */
		names: { amount: string; currency: string; period: string };
		amount: string;
		currency: string;
		period: string;
	} = $props();

	const currencies = [
		{ value: 'EUR', label: 'EUR', symbol: '\u20AC' },
		{ value: 'USD', label: 'USD', symbol: '$' },
		{ value: 'GBP', label: 'GBP', symbol: '\u00A3' },
		{ value: 'CHF', label: 'CHF', symbol: 'CHF' },
		{ value: 'CAD', label: 'CAD', symbol: 'CA$' }
	];

	const periods = [
		{ value: 'hour', label: 'Hour' },
		{ value: 'day', label: 'Day' },
		{ value: 'week', label: 'Week' },
		{ value: 'month', label: 'Month' },
		{ value: 'year', label: 'Year' }
	];

	const field =
		'w-full rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-3 py-2 text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none';
</script>

<div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
	<input
		type="number"
		name={names.amount}
		aria-label="Amount"
		bind:value={amount}
		step="0.01"
		min="0"
		required
		placeholder="Amount"
		class="{field} max-sm:col-span-2"
	/>
	<select name={names.currency} aria-label="Currency" bind:value={currency} class={field}>
		{#each currencies as curr (curr.value)}
			<option value={curr.value}>{curr.label} ({curr.symbol})</option>
		{/each}
		{#if !currencies.some((curr) => curr.value === currency)}
			<option value={currency}>{currency}</option>
		{/if}
	</select>
	<select name={names.period} aria-label="Period" bind:value={period} class={field}>
		{#each periods as option (option.value)}
			<option value={option.value}>Per {option.label.toLowerCase()}</option>
		{/each}
	</select>
</div>
