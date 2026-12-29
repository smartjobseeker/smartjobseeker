<script lang="ts">
	import { resolve } from '$app/paths';
	import SiteSeo from '#lib/components/site/SiteSeo.svelte';
	import { track } from '#lib/tools/analytics.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const price = (cents: number) => (cents === 0 ? 'Free' : `€${(cents / 100).toFixed(0)}`);

	const limit = (n: number, unit: string) =>
		n === -1 ? `Unlimited ${unit}` : `${n.toLocaleString()} ${unit}`;

	const bytes = (n: number) => {
		if (n === -1) return 'Unlimited storage';
		const mb = n / 1024 / 1024;
		return mb >= 1024
			? `${Math.round(mb / 1024)} GB of documents`
			: `${Math.round(mb)} MB of documents`;
	};

	// The plan people land on. With four plans the third is the intended
	// default; with one (the self-hosted OSS build) there is nothing to feature.
	const featured = $derived(data.plans[2]?.available ? data.plans[2].id : null);
	const allAvailable = $derived(data.plans.every((plan) => plan.available));

	// Where a plan's button leads. Signed in it is an upgrade; signed out it is
	// the funnel's entry: the signup form when registration is open.
	const next = $derived<'billing' | 'signup' | 'login'>(
		data.signedIn ? 'billing' : data.registrationOpen ? 'signup' : 'login'
	);
</script>

<SiteSeo
	title="Pricing"
	description="Plans for finding, matching and applying to jobs, from free to unlimited."
/>

<main class="py-12 sm:py-16">
	<div class="mx-auto max-w-6xl px-4 sm:px-6">
		<header class="text-center">
			<h1 class="site-display text-3xl font-semibold sm:text-4xl">Pricing</h1>
			<p class="mx-auto mt-4 max-w-2xl text-[var(--dash-text-secondary)]">
				Every plan includes the whole product: profiles, tailored CVs, application tracking,
				interview prep. What differs is how much AI work you can put through it each month.
			</p>
			{#if !allAvailable}
				<p class="mx-auto mt-4 max-w-2xl font-medium">
					Paid plans aren't for sale yet. Until they are, everybody starts on the free plan.
				</p>
			{/if}
		</header>

		<div
			class="mt-12 grid gap-6 {data.plans.length > 1
				? 'sm:grid-cols-2 lg:grid-cols-4'
				: 'mx-auto max-w-md'}"
		>
			{#each data.plans as plan (plan.id)}
				<div
					class="flex flex-col rounded-xl border p-6 transition-colors"
					style="background-color: var(--dash-card); border-color: {plan.id === featured
						? 'var(--dash-primary)'
						: 'var(--dash-border)'};"
				>
					<h2 class="text-lg font-semibold">{plan.name}</h2>
					<p class="mt-1 min-h-10 text-sm text-[var(--dash-text-secondary)]">
						{plan.description}
					</p>

					<p class="mt-4">
						<span class="text-3xl font-bold">{price(plan.priceMonthly)}</span>
						{#if plan.priceMonthly > 0}
							<span class="text-sm text-[var(--dash-text-secondary)]">/month</span>
						{/if}
					</p>

					<ul class="mt-6 space-y-2 text-sm text-[var(--dash-text-secondary)]">
						<li>{limit(plan.limits.profiles, 'profiles')}</li>
						<li>{limit(plan.limits.resumeVersions, 'CV versions')}</li>
						<li>{limit(plan.limits.maxDocumentProjects, 'document projects')}</li>
						<li>{bytes(plan.limits.maxDocumentBytes)}</li>
						{#if plan.limits.extraCredits}
							<li>Add extra usage any time</li>
						{/if}
					</ul>

					{#if plan.usageExample.length}
						<div
							class="mt-6 rounded-lg p-3 text-xs text-[var(--dash-text-secondary)]"
							style="background-color: var(--dash-bg-secondary);"
						>
							<p class="mb-1 font-medium text-[var(--dash-text)]">Roughly enough for</p>
							<ul class="space-y-1">
								{#each plan.usageExample as example (example)}
									<li>{example}</li>
								{/each}
							</ul>
						</div>
					{/if}

					<!-- At the foot of the card, so the buttons line up when one card's text runs longer. -->
					<div class="mt-auto pt-6">
						{#if plan.available}
							<a
								href={resolve(next)}
								onclick={() => track('pricing_plan_clicked', { plan: plan.id, next })}
								class="flex justify-center rounded-lg px-4 py-2 text-sm font-semibold transition-colors"
								style={plan.id === featured
									? 'background-color: var(--dash-primary); color: white;'
									: 'border: 1px solid var(--dash-border); color: var(--dash-text);'}
							>
								{data.signedIn
									? 'Choose plan'
									: data.registrationOpen
										? 'Create account'
										: 'Sign in'}
							</a>
						{:else}
							<p class="py-2 text-center text-sm text-[var(--dash-text-secondary)]">
								Not for sale yet
							</p>
						{/if}
					</div>
				</div>
			{/each}
		</div>
		<p class="mt-3 text-xs text-[var(--dash-text-secondary)]">
			Prices include VAT. Businesses with a VAT number pay the same amount without it.
		</p>

		{#if data.costExamples.length}
			<section class="mt-16">
				<h2 class="text-xl font-semibold">What things cost</h2>
				<p class="mt-2 text-sm text-[var(--dash-text-secondary)]">
					Your plan's monthly allowance goes on the work that costs us money to run: importing and
					scoring jobs, and generating or revising text. Tracking applications, editing your profile
					and exporting a CV you have already made are free. Past the allowance, the same work comes
					out of extra usage at about these amounts. They are averages, not prices.
				</p>
				<div class="mt-6 overflow-x-auto">
					<table class="w-full min-w-md text-left text-sm">
						<thead class="text-[var(--dash-text-secondary)]">
							<tr class="border-b" style="border-color: var(--dash-border);">
								<th class="py-2 pr-4 font-medium">Task</th>
								<th class="py-2 font-medium">From extra usage</th>
							</tr>
						</thead>
						<tbody>
							{#each data.costExamples as example (example.label)}
								<tr class="border-b last:border-0" style="border-color: var(--dash-border);">
									<td class="py-2 pr-4">{example.label}</td>
									<td class="py-2 tabular-nums">
										{example.euros === 0 ? 'Free' : `about €${example.euros.toFixed(2)}`}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</section>
		{/if}

		{#if data.extraUsageFromEuro}
			<section class="mt-12">
				<h2 class="text-xl font-semibold">Running out?</h2>
				<p class="mt-2 text-sm text-[var(--dash-text-secondary)]">
					Add extra usage from €{data.extraUsageFromEuro}, on any plan. It is used only once your
					plan runs out, and it doesn't expire at the end of the month.
				</p>
			</section>
		{/if}

		<p class="mt-16 text-sm text-[var(--dash-text-secondary)]">
			Questions about what a plan covers?
			<a class="underline" href={resolve('/(site)/guide/[slug]', { slug: 'usage' })}>
				Usage and costs
			</a> in the guide goes through it.
		</p>
	</div>
</main>
