<script lang="ts">
	/*
	 * These hrefs are bare query strings ("?period=...") against the page already
	 * open. No route changes, so there is no route id to resolve.
	 */
	import type { PageData } from './$types';
	import { faChartLine } from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../../profile/components/SectionHeader.svelte';
	import Card from '../../components/Card.svelte';

	let { data }: { data: PageData } = $props();

	/**
	 * Calls that could have cost money. A local llmCache hit never reached a
	 * provider and a failed call reported no usage, so counting either against
	 * coverage would report a gap where there is none.
	 */
	const billableCalls = $derived(
		data.summary.totalTransactions - data.summary.cacheHits - data.summary.failedCalls
	);

	function formatUsd(value: number): string {
		return value < 0.01 && value > 0 ? `$${value.toFixed(4)}` : `$${value.toFixed(2)}`;
	}

	function formatNumber(value: number): string {
		return value.toLocaleString();
	}

	function planLabel(plan: string): string {
		return plan.charAt(0).toUpperCase() + plan.slice(1);
	}
</script>

<div class="space-y-6">
	<SectionHeader title="Cost Analysis" icon={faChartLine} />

	<!-- Period selector -->
	<div class="flex flex-wrap items-center gap-3">
		<span class="text-sm text-[var(--dash-text-muted)]">Period:</span>
		{#each data.availableMonths as month (month.value)}
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href="?period={month.value}"
				class="rounded-md px-3 py-1 text-sm transition-colors {data.currentPeriod === month.value
					? 'bg-[var(--dash-accent)] text-white'
					: 'border border-[var(--dash-border)] bg-[var(--dash-card)] text-[var(--dash-text-muted)] hover:border-[var(--dash-accent)]'}"
			>
				{month.label}
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/each}
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<a
			href="?period=all"
			class="rounded-md px-3 py-1 text-sm transition-colors {data.currentPeriod === 'all'
				? 'bg-[var(--dash-accent)] text-white'
				: 'border border-[var(--dash-border)] bg-[var(--dash-card)] text-[var(--dash-text-muted)] hover:border-[var(--dash-accent)]'}"
		>
			All time
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</div>

	<!-- Summary cards -->
	<div class="grid grid-cols-2 gap-4 md:grid-cols-4">
		<Card padding="md">
			<div class="text-sm text-[var(--dash-text-muted)]">Revenue</div>
			<div class="text-2xl font-semibold text-[var(--dash-text)]">
				{formatUsd(data.summary.totalRevenueUsd)}
			</div>
			<div class="text-xs text-[var(--dash-text-muted)]">{data.periodLabel}</div>
		</Card>
		<Card padding="md">
			<div class="text-sm text-[var(--dash-text-muted)]">LLM Cost</div>
			<div class="text-2xl font-semibold text-[var(--dash-text)]">
				{formatUsd(data.summary.totalCostUsd)}
			</div>
			<div class="text-xs text-[var(--dash-text-muted)]">
				{formatNumber(data.summary.totalTransactions)} API calls
			</div>
		</Card>
		<Card padding="md">
			<div class="text-sm text-[var(--dash-text-muted)]">Margin</div>
			<div
				class="text-2xl font-semibold {data.summary.totalRevenueUsd - data.summary.totalCostUsd >= 0
					? 'text-green-500'
					: 'text-red-500'}"
			>
				{formatUsd(data.summary.totalRevenueUsd - data.summary.totalCostUsd)}
			</div>
			<div class="text-xs text-[var(--dash-text-muted)]">LLM costs only, excl. infra</div>
		</Card>
		<Card padding="md">
			<div class="text-sm text-[var(--dash-text-muted)]">Data Coverage</div>
			<div class="text-2xl font-semibold text-[var(--dash-text)]">
				{billableCalls > 0
					? Math.round(((billableCalls - data.summary.totalMissingCost) / billableCalls) * 100)
					: 100}%
			</div>
			<div class="text-xs text-[var(--dash-text-muted)]">
				{data.summary.totalMissingCost > 0
					? `${formatNumber(data.summary.totalMissingCost)} priced calls missing a rate`
					: 'Every billable call is priced'}
			</div>
			<div class="text-xs text-[var(--dash-text-muted)]">
				{formatNumber(data.summary.cacheHits)} cache hits, {formatNumber(data.summary.failedCalls)} failed
				(free)
			</div>
		</Card>
	</div>

	<!-- Cost by plan -->
	<Card padding="responsive">
		<h3 class="mb-4 text-lg font-semibold text-[var(--dash-text)]">Cost by Plan</h3>
		{#if data.planStats.length === 0}
			<p class="text-sm text-[var(--dash-text-muted)]">No AI transactions in this period.</p>
		{:else}
			<div class="space-y-3">
				{#each data.planStats as plan (plan.plan)}
					<div
						class="flex items-center justify-between border-b border-[var(--dash-border)] py-2 last:border-0"
					>
						<div>
							<span class="font-medium text-[var(--dash-text)]">{planLabel(plan.plan)}</span>
							<span class="ml-2 text-sm text-[var(--dash-text-muted)]">
								{plan.userCount} user{plan.userCount !== 1 ? 's' : ''}
							</span>
						</div>
						<div class="text-right">
							<div class="flex items-center gap-4">
								<div class="text-sm text-[var(--dash-text-muted)]">
									Revenue: <span class="text-[var(--dash-text)]">{formatUsd(plan.revenueUsd)}</span>
								</div>
								<div class="text-sm text-[var(--dash-text-muted)]">
									Cost: <span class="text-[var(--dash-text)]">{formatUsd(plan.totalCostUsd)}</span>
								</div>
								<div
									class="text-sm font-medium {plan.revenueUsd - plan.totalCostUsd >= 0
										? 'text-green-500'
										: 'text-red-500'}"
								>
									{formatUsd(plan.revenueUsd - plan.totalCostUsd)}
								</div>
							</div>
							<div class="text-xs text-[var(--dash-text-muted)]">
								{formatNumber(plan.transactions)} calls, {formatNumber(plan.totalCredits)} credits
								{#if plan.missingCost > 0}
									<span class="text-amber-500">({plan.missingCost} missing cost)</span>
								{/if}
							</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</Card>

	<!-- Cost by provider/model -->
	<Card padding="responsive">
		<h3 class="mb-4 text-lg font-semibold text-[var(--dash-text)]">Cost by Provider</h3>
		{#if data.providerStats.length === 0}
			<p class="text-sm text-[var(--dash-text-muted)]">
				No provider data available. Run the backfill script or wait for new transactions.
			</p>
		{:else}
			<div class="space-y-3">
				{#each data.providerStats as ps (ps.key)}
					<div
						class="flex items-center justify-between border-b border-[var(--dash-border)] py-2 last:border-0"
					>
						<div>
							<span class="font-medium text-[var(--dash-text)]">{ps.provider}</span>
							<span class="ml-1 text-sm text-[var(--dash-text-muted)]">/ {ps.model}</span>
						</div>
						<div class="text-right">
							<div class="text-sm text-[var(--dash-text)]">{formatUsd(ps.totalCostUsd)}</div>
							<div class="text-xs text-[var(--dash-text-muted)]">
								{formatNumber(ps.transactions)} calls, {formatNumber(ps.totalTokens)} tokens
							</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</Card>

	<!-- Cost by prompt -->
	<Card padding="responsive">
		<h3 class="mb-1 text-lg font-semibold text-[var(--dash-text)]">Cost by Feature</h3>
		<p class="mb-4 text-xs text-[var(--dash-text-muted)]">
			Grouped by the stored system prompt. Rows written before a template was last edited no longer
			match it and show their opening words instead.
		</p>
		{#if data.promptStats.length === 0}
			<p class="text-sm text-[var(--dash-text-muted)]">No AI calls in this period.</p>
		{:else}
			<div class="space-y-3">
				{#each data.promptStats as ps (ps.label)}
					<div
						class="flex items-center justify-between gap-4 border-b border-[var(--dash-border)] py-2 last:border-0"
					>
						<div class="min-w-0">
							<span
								class="font-medium text-[var(--dash-text)] {ps.matched ? 'font-mono text-sm' : ''}"
							>
								{ps.label}
							</span>
							{#if !ps.matched}
								<span class="ml-1 text-xs text-[var(--dash-text-muted)]">(retired prompt)</span>
							{/if}
						</div>
						<div class="shrink-0 text-right">
							<div class="text-sm text-[var(--dash-text)]">{formatUsd(ps.costUsd)}</div>
							<div class="text-xs text-[var(--dash-text-muted)]">
								{formatNumber(ps.calls)} calls, {formatNumber(ps.tokens)} tokens
							</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</Card>

	<!-- Top users by cost -->
	<Card padding="responsive">
		<h3 class="mb-4 text-lg font-semibold text-[var(--dash-text)]">Top Users by Cost</h3>
		{#if data.topUsers.length === 0}
			<p class="text-sm text-[var(--dash-text-muted)]">No user cost data available.</p>
		{:else}
			<div class="space-y-3">
				{#each data.topUsers as user, i (user.userId)}
					<div
						class="flex items-center justify-between border-b border-[var(--dash-border)] py-2 last:border-0"
					>
						<div class="flex items-center gap-3">
							<span class="w-6 text-right text-sm text-[var(--dash-text-muted)]">{i + 1}.</span>
							<div>
								<span class="font-medium text-[var(--dash-text)]">{user.name || user.email}</span>
								<span class="ml-2 text-xs text-[var(--dash-text-muted)] capitalize">
									{user.plan}
								</span>
							</div>
						</div>
						<div class="text-right">
							<div class="text-sm text-[var(--dash-text)]">{formatUsd(user.costUsd)}</div>
							<div class="text-xs text-[var(--dash-text-muted)]">
								{formatNumber(user.transactions)} calls, {formatNumber(user.credits)} credits
							</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</Card>
</div>
