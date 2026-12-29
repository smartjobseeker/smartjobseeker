<script lang="ts">
	/** The salary ask: what it is, what comes with it, and what it leaves. */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faBuilding } from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import type { SaveStatus } from '#lib/components/auto-save.svelte.ts';
	import { employedLines } from '#lib/salary/calculation.ts';
	import type { FxRates } from '#lib/salary/conversion.ts';
	import type { EmployedPeriod, EmployedSettings } from '#lib/salary/settings.ts';
	import { employedYear, grossPayPerYear } from '#lib/salary/take-home.ts';
	import AskInput from './AskInput.svelte';
	import RegionAsks from './RegionAsks.svelte';
	import TakeHome from './TakeHome.svelte';
	import { periodLabel, PERIODS } from './salary-ui';

	interface Props {
		settings: EmployedSettings;
		fxRates: FxRates;
		save: SaveStatus;
		/** Offered when they set this up without matching on permanent jobs. */
		onremove?: () => void;
	}

	let { settings = $bindable(), fxRates, save, onremove }: Props = $props();

	const year = $derived(employedYear(settings));
	const monthly = $derived(settings.period === 'month');

	/** Same gross pay in the new period, so switching never changes what they ask. */
	function setPeriod(period: EmployedPeriod) {
		if (period === settings.period) return;
		const factor =
			grossPayPerYear(settings, 1, settings.period) / grossPayPerYear(settings, 1, period);
		if (settings.amount != null) settings.amount = Math.round(settings.amount * factor);
		for (const ask of Object.values(settings.regions)) {
			if (ask.amount > 0) ask.amount = Math.round(ask.amount * factor);
		}
		settings.period = period;
	}

	const regionCount = $derived(Object.keys(settings.regions).length);
</script>

<Card padding="lg" class="flex flex-col">
	<div class="flex items-start justify-between gap-3">
		<div class="flex items-center gap-2">
			<FontAwesomeIcon icon={faBuilding} class="h-4 w-4 text-[var(--dash-primary)]" />
			<h3 class="text-base font-semibold text-[var(--dash-text)]">Employed</h3>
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
		A salary. Paid leave, holiday pay and a pension come with it.
	</p>

	<AskInput
		label="Salary you ask, before tax"
		amount={settings.amount}
		currency={settings.currency}
		per={settings.period}
		perOptions={PERIODS}
		placeholder={monthly ? 'e.g. 6000' : 'e.g. 80000'}
		onamount={(amount) => (settings.amount = amount)}
		oncurrency={(currency) => (settings.currency = currency)}
		onper={setPeriod}
	/>

	<TakeHome
		takeHome={year?.takeHome ?? null}
		onTop={[
			{ label: 'pension', amount: year?.pension ?? 0 },
			{ label: 'benefits', amount: year?.benefits ?? 0 }
		]}
		lines={employedLines(settings)}
		currency={settings.currency}
		onchange={(setting, value) => (settings[setting] = value)}
	/>
	{#if !year}
		<p class="mt-2 text-sm text-[var(--dash-text-muted)]">
			Enter a salary to see what it leaves you.
		</p>
	{/if}

	<details class="mt-3" open={regionCount > 0}>
		<summary
			class="cursor-pointer text-sm text-[var(--dash-text-secondary)] select-none hover:text-[var(--dash-text)]"
		>
			A different salary by region{#if regionCount > 0}<span
					class="ml-1 text-xs text-[var(--dash-text-muted)]"
				>
					{regionCount}
				</span>{/if}
		</summary>
		<div class="mt-3">
			<RegionAsks
				regions={settings.regions}
				per={periodLabel(settings.period)}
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
