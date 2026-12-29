<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import type { IconDefinition } from '@fortawesome/fontawesome-common-types';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowDown,
		faArrowUp,
		faBuilding,
		faChevronRight,
		faEquals,
		faPencil,
		faPlus,
		faSliders,
		faUser
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import AmountFields from '../AmountFields.svelte';
	import PayForm from '../PayForm.svelte';
	import {
		formatCurrency,
		normalizeSalaryPeriod,
		projectToHourly,
		compareSalary,
		type SalaryPeriod
	} from '#lib/salary/conversion.ts';
	import {
		askPer,
		offerGap,
		payMode,
		prepAsk,
		type ApplicationAsk
	} from '#lib/salary/application-pay.ts';
	import type { SalaryMode } from '#lib/salary/settings.ts';
	import { rateAsSalary, salaryAsRate } from '#lib/salary/take-home.ts';
	import { canonicalJobTypes, postedPayKind } from '#lib/salary/pay-fit.ts';
	import { formatOfferAmount, hasOfferContent } from '#lib/application-offer.ts';
	import { getStepperPhase } from '#lib/application-status.ts';
	import { REGIONS, buildDisplayMap } from '#lib/data/job-taxonomy.ts';

	/**
	 * Both sides of this job's pay, in a box each. "They pay" comes first: their
	 * offer, or what was agreed once the job is accepted, and what the posting
	 * says. "You ask" answers it, from Salary Prep unless an ask was set for this
	 * job. Salary Prep holds for every job, so it is linked to, not edited here.
	 * Each box is changed in place, and says how it sits against the other.
	 */
	const regionDisplayMap = buildDisplayMap(REGIONS);

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let app = $derived(data.application);
	let job = $derived(app.job);

	let editing = $state(false);
	let editAmount = $state('');
	let editCurrency = $state('EUR');
	let editPeriod = $state('month');

	const perLabel: Record<SalaryPeriod, string> = {
		hour: '/ hour',
		day: '/ day',
		week: '/ week',
		month: '/ month',
		year: '/ year',
		project: 'fixed price'
	};
	/** "/ month", or what was written when it is no period the app knows. */
	const per = (raw: string | null | undefined) => {
		const period = normalizeSalaryPeriod(raw);
		return period ? perLabel[period] : raw ? `/ ${raw}` : '';
	};

	/** The job's types as canonical values (`contract`, `full_time`, ...). */
	const jobTypes = $derived(canonicalJobTypes(job?.job_types));
	const asks = $derived({ employed: data.employed, freelance: data.freelance });

	// ---------------------------------------------------------------------
	// What they offer
	// ---------------------------------------------------------------------

	const tones: Record<string, string> = {
		plain: 'text-[var(--dash-text-secondary)]',
		good: 'font-medium text-[var(--dash-success)]',
		warn: 'font-medium text-[var(--dash-warning)]',
		bad: 'font-medium text-[var(--dash-error)]'
	};
	const sourceLink =
		'inline-flex items-center gap-1 text-xs text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-primary)]';
	const outlineButton =
		'inline-flex items-center gap-2 rounded-lg border border-[var(--dash-border)] px-3 py-2 text-sm text-[var(--dash-text)] transition-colors hover:border-[var(--dash-primary)] hover:text-[var(--dash-primary)]';
	const cancelButton =
		'rounded-lg border border-[var(--dash-border)] px-4 py-2 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-50';
	const saveButton =
		'rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-50';

	const accepted = $derived(app.status === 'accepted');
	/** Far enough along for an amount of theirs to exist, so there is one to add. */
	const canHaveOffer = $derived(accepted || getStepperPhase(app.status) === 'negotiating');
	let editingPay = $state(false);
	const offer = $derived(app.offer_terms?.base != null ? app.offer_terms : null);
	const offerAmount = $derived(offer ? formatOfferAmount({ ...offer, period: null }) : null);
	const offerExtras = $derived(
		offer
			? [
					{ label: 'Bonus', value: offer.bonus },
					{ label: 'Equity', value: offer.equity }
				].filter((t) => !!t.value)
			: []
	);

	// ---------------------------------------------------------------------
	// What the applicant asks
	// ---------------------------------------------------------------------

	const kind = $derived(payMode(jobTypes, offer?.period, job?.salary_period));
	/** Their own pick, on a job that doesn't say which kind it is. */
	let picked = $state<SalaryMode | null>(null);
	const prep = $derived({
		employed: prepAsk(asks, 'employed', job?.region),
		freelance: prepAsk(asks, 'freelance', job?.region)
	});
	const otherMode = (mode: SalaryMode): SalaryMode =>
		mode === 'employed' ? 'freelance' : 'employed';
	const mode = $derived(kind.known ? kind.mode : (picked ?? kind.mode));
	const canSwitch = $derived(!kind.known && !!prep.employed && !!prep.freelance);

	const ask = $derived.by((): ApplicationAsk | null => {
		if (app.salary_expectation) {
			return {
				amount: Number(app.salary_expectation),
				currency: app.salary_currency || 'EUR',
				period: normalizeSalaryPeriod(app.salary_period) ?? 'month',
				source: 'saved',
				region: null,
				also: null
			};
		}
		// On a job that doesn't say, the ask they have set up will do.
		return prep[mode] ?? (kind.known ? null : prep[otherMode(mode)]);
	});

	const alsoNote = $derived(
		(data.employed?.extraPayPct ?? 0) > 0
			? { year: ' incl. holiday pay', month: ' excl. holiday pay' }
			: { year: '', month: '' }
	);

	function startEdit() {
		editAmount = ask ? String(ask.amount) : '';
		editCurrency = ask?.currency ?? 'EUR';
		editPeriod = ask?.period ?? 'month';
		editing = true;
	}

	function handleSubmit() {
		return async ({
			result,
			update
		}: {
			result: { type: string };
			update: () => Promise<void>;
		}) => {
			await update();
			if (result.type === 'success') editing = false;
		};
	}

	const gap = $derived(offer ? offerGap(offer, ask, asks, data.fxRates) : null);

	// ---------------------------------------------------------------------
	// What the posting says
	// ---------------------------------------------------------------------

	const jobHasSalary = $derived(!!job && (job.salary_min != null || job.salary_max != null));
	const jobRange = $derived.by(() => {
		if (!job) return '';
		const { salary_min: min, salary_max: max } = job;
		const money = (v: number) => formatCurrency(v, job.salary_currency || 'EUR');
		if (min != null && max != null) {
			return min === max ? money(min) : `${money(min)} \u2013 ${money(max)}`;
		}
		if (min != null) return `From ${money(min)}`;
		return max != null ? `Up to ${money(max)}` : '';
	});

	/**
	 * The posting's pay as the other kind of work, by their Salary Prep numbers:
	 * a contract's rate as the salary that keeps the same, or a job's salary as
	 * the rate that does. Needs both asks set up, since it uses the assumptions
	 * of each.
	 */
	const postedAsOther = $derived.by(() => {
		if (!job || !data.employed || !data.freelance) return null;
		const period = normalizeSalaryPeriod(job.salary_period);
		const currency = job.salary_currency || 'EUR';
		const values = [job.salary_min, job.salary_max].filter((v): v is number => v != null);
		if (values.length === 0) return null;
		const e = data.employed;
		const f = data.freelance;

		// A rate or a fee, a salary, or neither: see `postedPayKind`.
		const kind = postedPayKind(period, jobTypes);

		let converted: (number | null)[];
		let currencyOut: string;
		let perOther: string;
		if (kind === 'freelance' && (period === 'hour' || period === 'day' || period === 'month')) {
			converted = values.map((amount) =>
				rateAsSalary(e, f, { amount, unit: period, currency }, data.fxRates)
			);
			currencyOut = e.currency;
			perOther = `${perLabel[e.period]} as a salary`;
		} else if (kind === 'employed' && (period === 'month' || period === 'year')) {
			converted = values.map((amount) =>
				salaryAsRate(e, f, { amount, period, currency }, data.fxRates)
			);
			currencyOut = f.currency;
			perOther = `${perLabel[f.unit]} freelance`;
		} else {
			return null;
		}
		if (converted.some((v) => v == null)) return null;
		const amounts = [...new Set(converted.map((v) => Math.round(v as number)))];
		return {
			range: amounts.map((v) => formatCurrency(v, currencyOut)).join(' \u2013 '),
			per: perOther
		};
	});

	/** How the ask sits against the posting's pay, compared per the posting's own period. */
	const fit = $derived.by(() => {
		if (!ask || !job || !jobHasSalary) return 'unknown' as const;
		const period = normalizeSalaryPeriod(job.salary_period);
		const same =
			(period && askPer(ask, period, job.salary_currency || 'EUR', asks, data.fxRates)) ?? ask;
		return compareSalary(
			same.amount,
			same.currency,
			same.period,
			job.salary_min,
			job.salary_max,
			job.salary_currency,
			job.salary_period,
			data.fxRates,
			job.salary_duration_weeks
		);
	});
</script>

{#snippet amountLine(amount: string, unit: string, large: boolean)}
	<p class="text-[var(--dash-text)]">
		<span class={large ? 'text-2xl font-bold' : 'text-lg font-semibold'}>{amount}</span>
		<span class="text-sm text-[var(--dash-text-secondary)]">{unit}</span>
	</p>
{/snippet}

{#snippet boxHead(icon: IconDefinition, title: string, edit: (() => void) | null)}
	<div class="mb-4 flex items-center gap-2">
		<FontAwesomeIcon {icon} class="h-4 w-4 text-[var(--dash-primary)]" />
		<h2 class="flex-1 text-base font-semibold text-[var(--dash-text)]">{title}</h2>
		{#if edit}
			<button
				type="button"
				onclick={edit}
				class="-m-2 rounded-md p-2 text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-primary)]"
				aria-label="Edit: {title}"
				title="Edit"
			>
				<FontAwesomeIcon icon={faPencil} class="h-4 w-4" />
			</button>
		{/if}
	</div>
{/snippet}

<!-- A line under an amount. An icon and a colour only for how it compares. -->
{#snippet detail(text: string, tone = 'plain', icon: IconDefinition | null = null)}
	<p class="flex items-center gap-1.5 text-sm {tones[tone]}">
		{#if icon}<FontAwesomeIcon {icon} class="h-3 w-3 shrink-0" />{/if}
		{text}
	</p>
{/snippet}

{#snippet offerBelow()}
	{#each offerExtras as extra (extra.label)}
		{@render detail(`${extra.label}: ${extra.value}`)}
	{/each}
	{#if gap}
		{#if gap.amount === 0}
			{@render detail('Your ask', 'good', faEquals)}
		{:else}
			{@render detail(
				`${formatCurrency(Math.abs(gap.amount), gap.currency)} ${per(gap.period)} ${gap.amount < 0 ? 'below' : 'above'} your ask`,
				accepted ? 'plain' : gap.amount < 0 ? 'bad' : 'good',
				gap.amount < 0 ? faArrowDown : faArrowUp
			)}
		{/if}
	{/if}
	<a
		href={resolve('/(app)/applications/[id]/activity', { id: String(app.id) })}
		title="Read by AI from your activity"
		class={sourceLink}
	>
		From Activity
		<FontAwesomeIcon icon={faChevronRight} class="h-2.5 w-2.5" />
	</a>
{/snippet}

{#snippet jobBelow()}
	{#if normalizeSalaryPeriod(job?.salary_period) === 'project' && job?.salary_duration_weeks}
		{@const weeks = `${job.salary_duration_weeks} week${job.salary_duration_weeks === 1 ? '' : 's'}`}
		{@const hourly =
			job.salary_min &&
			formatCurrency(
				Math.round(projectToHourly(job.salary_min, job.salary_duration_weeks)),
				job.salary_currency || 'EUR'
			)}
		{@render detail(hourly ? `${weeks}, ≈ ${hourly} / hour` : weeks)}
	{/if}
	{#if postedAsOther}
		{@render detail(`≈ ${postedAsOther.range} ${postedAsOther.per}`)}
	{/if}
{/snippet}

{#snippet askBelow(ask: ApplicationAsk)}
	{#if ask.also}
		{@render detail(
			`${formatCurrency(ask.also.amount, ask.also.currency)} ${per(ask.also.period)}${
				ask.also.period === 'year'
					? alsoNote.year
					: ask.also.period === 'month'
						? alsoNote.month
						: ''
			}`
		)}
	{/if}
	{#if fit === 'above'}
		{@render detail('Above their range', 'bad', faArrowUp)}
	{:else if fit === 'below'}
		{@render detail('Below their range', 'warn', faArrowDown)}
	{:else if fit === 'within'}
		{@render detail('In their range', 'good', faEquals)}
	{/if}
	{#if ask.source === 'saved'}
		{@render detail('This job only')}
	{/if}
	<a
		href={resolve('applications/salary')}
		class="inline-flex items-center gap-1.5 pt-1 text-sm text-[var(--dash-primary)] hover:underline"
	>
		<FontAwesomeIcon icon={faSliders} class="h-3.5 w-3.5" />
		{ask.source === 'saved' ? 'Salary Prep' : 'From Salary Prep'}{ask.region
			? `: ${regionDisplayMap.get(ask.region) ?? ask.region}`
			: ''}
	</a>
{/snippet}

<!-- For a job that doesn't say which kind of work it is. -->
{#snippet kindSwitch()}
	<div
		class="mb-3 grid grid-cols-2 rounded-lg bg-[var(--dash-bg)] p-1 text-sm"
		role="group"
		aria-label="Kind of work"
	>
		{#each [{ value: 'employed', label: 'Salary' }, { value: 'freelance', label: 'Freelance' }] as const as option (option.value)}
			<button
				type="button"
				aria-pressed={mode === option.value}
				onclick={() => (picked = option.value)}
				class="rounded-md px-3 py-1 transition-colors {mode === option.value
					? 'bg-[var(--dash-card)] font-medium text-[var(--dash-text)] shadow-sm'
					: 'text-[var(--dash-text-secondary)] hover:text-[var(--dash-text)]'}"
			>
				{option.label}
			</button>
		{/each}
	</div>
{/snippet}

{#snippet editForm()}
	<form method="POST" action="?/updateSalary" use:enhance={handleSubmit} class="space-y-3">
		<p class="text-sm text-[var(--dash-text-muted)]">This job only</p>
		<AmountFields
			names={{ amount: 'salary_expectation', currency: 'salary_currency', period: 'salary_period' }}
			bind:amount={editAmount}
			bind:currency={editCurrency}
			bind:period={editPeriod}
		/>
		<div class="flex flex-wrap items-center justify-end gap-2">
			{#if ask?.source === 'saved'}
				<button
					type="submit"
					formaction="?/clearSalary"
					formnovalidate
					class="mr-auto flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm text-[var(--dash-text-secondary)] transition-colors hover:bg-[var(--dash-bg)] hover:text-[var(--dash-primary)]"
				>
					<FontAwesomeIcon icon={faSliders} class="h-3.5 w-3.5" />
					Use Salary Prep
				</button>
			{/if}
			<button type="button" onclick={() => (editing = false)} class={cancelButton}>Cancel</button>
			<button type="submit" class={saveButton}>Save</button>
		</div>
	</form>
{/snippet}

<div class="space-y-4">
	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	<div class="grid items-start gap-4 md:grid-cols-2">
		{#if offer || canHaveOffer || jobHasSalary}
			<Card padding="responsive">
				{@render boxHead(
					faBuilding,
					'They pay',
					offer && !editingPay ? () => (editingPay = true) : null
				)}
				<div class="space-y-4">
					{#if offer || canHaveOffer}
						<div>
							<p class="mb-1 text-sm text-[var(--dash-text-muted)]">
								{accepted ? 'Agreed' : 'Offer'}
							</p>
							{#if editingPay}
								<PayForm
									applicationId={app.id}
									offer={hasOfferContent(app.offer_terms) ? app.offer_terms : null}
									{accepted}
									postedCurrency={job?.salary_currency ?? null}
									postedPeriod={job?.salary_period ?? null}
									onclose={() => (editingPay = false)}
								/>
							{:else if offer}
								{@render amountLine(offerAmount ?? '', per(offer.period), true)}
								<div class="mt-2 space-y-1">
									{@render offerBelow()}
								</div>
							{:else}
								<button type="button" onclick={() => (editingPay = true)} class={outlineButton}>
									<FontAwesomeIcon icon={faPlus} class="h-3.5 w-3.5" />
									Add amount
								</button>
							{/if}
						</div>
					{/if}
					{#if jobHasSalary}
						<div class={offer || canHaveOffer ? 'border-t border-[var(--dash-border)] pt-4' : ''}>
							<p class="mb-1 text-sm text-[var(--dash-text-muted)]">Job posting</p>
							{@render amountLine(jobRange, per(job?.salary_period), !offer && !canHaveOffer)}
							<div class="mt-1 space-y-1 empty:hidden">
								{@render jobBelow()}
							</div>
						</div>
					{/if}
				</div>
			</Card>
		{/if}

		<Card padding="responsive">
			{@render boxHead(faUser, 'You ask', ask && !editing ? startEdit : null)}
			{#if editing}
				{@render editForm()}
			{:else}
				{#if canSwitch && ask?.source === 'prep'}
					{@render kindSwitch()}
				{/if}
				{#if ask}
					{@render amountLine(formatCurrency(ask.amount, ask.currency), per(ask.period), true)}
					<div class="mt-2 space-y-1">{@render askBelow(ask)}</div>
				{:else}
					<div class="flex flex-wrap gap-2">
						<a href={resolve('applications/salary')} class={outlineButton}>
							<FontAwesomeIcon icon={faSliders} class="h-3.5 w-3.5" />
							Set up Salary Prep
						</a>
						<button type="button" onclick={startEdit} class={outlineButton}>
							<FontAwesomeIcon icon={faPlus} class="h-3.5 w-3.5" />
							Add amount
						</button>
					</div>
				{/if}
			{/if}
		</Card>
	</div>
</div>
