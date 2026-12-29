<script lang="ts">
	/** The freelance ask: the rate, what freelancing costs, and what it leaves. */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faLaptop } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import type { SaveStatus } from '#lib/components/auto-save.svelte.ts';
	import { freelanceLines } from '#lib/salary/calculation.ts';
	import { formatCurrency, type FxRates } from '#lib/salary/conversion.ts';
	import type { FreelanceSettings, FreelanceUnit } from '#lib/salary/settings.ts';
	import { freelanceYear, unitsPerYear } from '#lib/salary/take-home.ts';
	import AskInput from './AskInput.svelte';
	import RegionAsks from './RegionAsks.svelte';
	import TakeHome from './TakeHome.svelte';
	import { unitLabel, UNITS } from './salary-ui';

	interface Props {
		settings: FreelanceSettings;
		fxRates: FxRates;
		save: SaveStatus;
		/** Offered when they set this up without matching on contract work. */
		onremove?: () => void;
	}

	let { settings = $bindable(), fxRates, save, onremove }: Props = $props();

	const year = $derived(freelanceYear(settings));
	const money = (n: number) => formatCurrency(Math.round(n), settings.currency);
	const fee = $derived(settings.unit === 'month');

	/** Same yearly revenue in the new unit, so switching never changes what they ask. */
	function setUnit(unit: FreelanceUnit) {
		if (unit === settings.unit) return;
		const from = unitsPerYear(settings, settings.unit);
		const to = unitsPerYear(settings, unit);
		if (from > 0 && to > 0) {
			const factor = from / to;
			if (settings.amount != null) settings.amount = Math.round(settings.amount * factor);
			for (const ask of Object.values(settings.regions)) {
				if (ask.amount > 0) ask.amount = Math.round(ask.amount * factor);
			}
		}
		settings.unit = unit;
	}

	/** The same rate in the neighbouring unit, for a feel of it. */
	const alsoAs = $derived.by(() => {
		if (settings.amount == null) return null;
		if (settings.unit === 'hour') return `${money(settings.amount * 8)} a day`;
		if (settings.unit === 'day') return `${money(settings.amount / 8)} an hour`;
		return null;
	});

	const regionCount = $derived(Object.keys(settings.regions).length);
</script>

<Card padding="lg" class="flex flex-col">
	<div class="flex items-start justify-between gap-3">
		<div class="flex items-center gap-2">
			<FontAwesomeIcon icon={faLaptop} class="h-4 w-4 text-[var(--dash-primary)]" />
			<h3 class="text-base font-semibold text-[var(--dash-text)]">Freelance</h3>
		</div>
		{#if onremove}
			<button
				type="button"
				onclick={onremove}
				class="text-xs text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-error)]"
			>
				Remove
			</button>
		{/if}
	</div>
	<p class="mt-1 mb-4 text-sm text-[var(--dash-text-secondary)]">
		A rate you invoice. Leave, pension and costs are your own.
	</p>

	<AskInput
		label="Rate you ask"
		amount={settings.amount}
		currency={settings.currency}
		per={settings.unit}
		perOptions={UNITS}
		placeholder={fee ? 'e.g. 11000' : settings.unit === 'day' ? 'e.g. 650' : 'e.g. 85'}
		onamount={(amount) => (settings.amount = amount)}
		oncurrency={(currency) => (settings.currency = currency)}
		onper={setUnit}
	/>
	{#if fee}
		<p class="mt-1.5 text-xs text-[var(--dash-text-muted)]">
			A fixed monthly fee, as on a B2B contract.
		</p>
	{:else if alsoAs}
		<p class="mt-1.5 text-xs text-[var(--dash-text-muted)]">That is {alsoAs}.</p>
	{/if}

	<TakeHome
		takeHome={year?.takeHome ?? null}
		onTop={[{ label: 'pension', amount: year?.pension ?? 0 }]}
		lines={freelanceLines(settings)}
		currency={settings.currency}
		onchange={(setting, value) => (settings[setting] = value)}
	/>
	{#if !year}
		<p class="mt-2 text-sm text-[var(--dash-text-muted)]">
			Enter a rate to see what it leaves you.
		</p>
	{/if}

	<details class="mt-3" open={regionCount > 0}>
		<summary
			class="cursor-pointer text-sm text-[var(--dash-text-secondary)] select-none hover:text-[var(--dash-text)]"
		>
			A different rate by region{#if regionCount > 0}<span
					class="ml-1 text-xs text-[var(--dash-text-muted)]"
				>
					{regionCount}
				</span>{/if}
		</summary>
		<div class="mt-3">
			<RegionAsks
				regions={settings.regions}
				per={unitLabel(settings.unit)}
				currency={settings.currency}
				{fxRates}
				onchange={(regions) => (settings.regions = regions)}
			/>
		</div>
	</details>

	<div class="mt-auto flex justify-end pt-4">
		<AutoSaveIndicator field={save} />
	</div>
</Card>
