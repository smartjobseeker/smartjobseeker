<script lang="ts">
	import { resolve } from '$app/paths';
	import SiteSeo from '#lib/components/site/SiteSeo.svelte';
	import { track } from '#lib/tools/analytics.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const price = (cents: number) => `€${(cents / 100).toFixed(0)}`;

	const limit = (n: number, unit: string) =>
		n === -1 ? `Unlimited ${unit}` : `${n.toLocaleString()} ${unit}`;

	const storage = (n: number) => {
		if (n === -1) return 'Unlimited storage';
		const mb = n / 1024 / 1024;
		return mb >= 1024 ? `${Math.round(mb / 1024)} GB of files` : `${Math.round(mb)} MB of files`;
	};

	// The paid plan, once it can be bought. The self-hosted build has one plan and
	// nothing to feature.
	const featured = $derived(data.plans.find((plan) => plan.priceMonthly > 0 && plan.available)?.id);
	const allAvailable = $derived(data.plans.every((plan) => plan.available));

	// Where a plan's button leads. Signed in it is an upgrade; signed out it is
	// the funnel's entry: the signup form when registration is open.
	const next = $derived<'billing' | 'signup' | 'login'>(
		data.signedIn ? 'billing' : data.registrationOpen ? 'signup' : 'login'
	);
</script>

<SiteSeo
	title="Pricing"
	description="Start free, and pay only while you look for work: by the month, or once for three months."
/>

<main class="py-12 sm:py-16">
	<div class="mx-auto max-w-6xl px-4 sm:px-6">
		<header class="text-center">
			<h1 class="site-display text-3xl font-semibold sm:text-4xl">Pricing</h1>
			<p class="mx-auto mt-4 max-w-2xl text-[var(--dash-text-secondary)]">
				Every plan has the whole product: finding jobs, tailored CVs, letters, application tracking
				and interview prep. What differs is how much AI work you can put through it.
			</p>
			{#if !allAvailable}
				<p class="mx-auto mt-4 max-w-2xl font-medium">
					The paid plan isn't for sale yet. Until it is, everybody is on the free one.
				</p>
			{/if}
		</header>

		<div
			class="mx-auto mt-12 grid gap-6 {data.plans.length > 1
				? 'max-w-4xl sm:grid-cols-2'
				: 'max-w-md'}"
		>
			{#each data.plans as plan (plan.id)}
				<div
					class="flex flex-col rounded-xl border p-6 transition-colors"
					style="background-color: var(--dash-card); border-color: {plan.id === featured
						? 'var(--dash-primary)'
						: 'var(--dash-border)'};"
				>
					<h2 class="text-lg font-semibold">{plan.name}</h2>
					<p class="mt-1 text-sm text-[var(--dash-text-secondary)]">{plan.description}</p>

					<p class="mt-4">
						<span class="text-3xl font-bold">{price(plan.priceMonthly)}</span>
						{#if plan.priceMonthly > 0}
							<span class="text-sm text-[var(--dash-text-secondary)]">a month</span>
						{/if}
						{#if plan.pass}
							<span class="text-sm text-[var(--dash-text-secondary)]">or</span>
							<span class="text-3xl font-bold">{price(plan.pass.price)}</span>
							<span class="text-sm text-[var(--dash-text-secondary)]">
								for {plan.pass.months} months
							</span>
						{/if}
					</p>
					{#if plan.pass}
						<p class="mt-2 text-sm text-[var(--dash-text-secondary)]">
							By the month it renews until you stop it, and we email you before each payment. The {plan
								.pass.months} months you pay once, and they end by themselves.
						</p>
					{/if}

					<ul class="mt-6 ml-4 list-disc space-y-2 text-sm">
						{#each plan.includes as line (line)}
							<li>{line}</li>
						{/each}
					</ul>
					<p class="mt-4 text-xs text-[var(--dash-text-secondary)]">
						{limit(plan.limits.profiles, 'profiles')} · {limit(
							plan.limits.maxDocumentProjects,
							'document projects'
						)} · {storage(plan.limits.maxStorageBytes)}
					</p>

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
									? 'Go to your plan'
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
		<p class="mx-auto mt-3 max-w-4xl text-xs text-[var(--dash-text-secondary)]">
			Prices include VAT. Businesses with a VAT number pay the same amount without it.
		</p>

		{#if data.costExamples.length}
			<section class="mt-16">
				<h2 class="text-xl font-semibold">What things cost</h2>
				<p class="mt-2 text-sm text-[var(--dash-text-secondary)]">
					Your plan goes on the work that costs us money: reading and matching the jobs you import,
					and writing with the AI. Tracking applications, editing your profile, PDFs and your daily
					jobs use nothing. Past your plan, the same work comes out of extra usage at about these
					amounts. They are averages: what counts is what the AI read and wrote for you.
				</p>
				<table class="mt-6 w-full text-left text-sm">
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
								<td class="py-2 tabular-nums">about €{example.euros.toFixed(2)}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</section>
		{/if}

		{#if data.extraUsageFromEuro}
			<section class="mt-12">
				<h2 class="text-xl font-semibold">Running out?</h2>
				<p class="mt-2 text-sm text-[var(--dash-text-secondary)]">
					Add extra usage from €{data.extraUsageFromEuro}, on either plan. It is used only once your
					plan runs out, and it doesn't expire.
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
