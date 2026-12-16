<script lang="ts">
	/*
	 * Every letter and answer across the applications, each opening its editor
	 * on its application's page. That editor keeps the text's versions; this
	 * list once had a plain textarea of its own that saved past them.
	 *
	 * goto() here carries a bare query string against the page already open. No
	 * route changes, so there is no route id to resolve.
	 */
	import type { PageData } from './$types';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { faEnvelope, faLayerGroup, faQuestionCircle } from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../../profile/components/SectionHeader.svelte';
	import EmptyState from '../../profile/components/EmptyState.svelte';
	import ItemCard from '../../profile/components/ItemCard.svelte';
	import EntryMeta from '../../profile/components/EntryMeta.svelte';
	import FilterTabs from '../../components/FilterTabs.svelte';
	import { letterLabel } from '#lib/texts/letter-label.ts';

	let { data }: { data: PageData } = $props();

	let items = $derived(data.items);
	let currentType = $derived(data.currentType);

	const typeFilters = [
		{ value: 'all', label: 'All', icon: faLayerGroup },
		{ value: 'letters', label: 'Letters', icon: faEnvelope },
		{ value: 'questions', label: 'Questions', icon: faQuestionCircle }
	];

	function getItemId(item: (typeof items)[0]): string {
		return `${item.itemType}-${item.id}`;
	}

	function itemHref(item: (typeof items)[0]): string {
		const id = String(item.application.id);
		return item.itemType === 'letter'
			? resolve('/(app)/applications/[id]/texts/[letterId]', { id, letterId: String(item.id) })
			: resolve('/(app)/applications/[id]/texts/questions/[qid]', { id, qid: String(item.id) });
	}

	function formatDate(date: Date | string | null): string {
		if (!date) return '';
		const d = typeof date === 'string' ? new Date(date) : date;
		return d.toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}

	function filterByType(type: string) {
		const params = new SvelteURLSearchParams();
		if (type !== 'all') {
			params.set('type', type);
		}
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(`?${params.toString()}`);
	}
</script>

<svelte:head>
	<title>Letter Templates - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<SectionHeader title="Texts" icon={faEnvelope} />

	<!-- Type Filter -->
	<FilterTabs filters={typeFilters} value={currentType} onchange={filterByType} />

	<!-- Items List -->
	{#if items.length === 0}
		<EmptyState
			icon={faEnvelope}
			title="No texts yet"
			description={currentType === 'all'
				? 'Cover letters and question answers will appear here as you apply for jobs.'
				: currentType === 'letters'
					? "No letters found. Create letters from the application's Texts tab."
					: 'No questions found.'}
		/>
	{:else}
		<div class="space-y-3">
			{#each items as item (getItemId(item))}
				{@const isLetter = item.itemType === 'letter'}
				<ItemCard
					id={item.id}
					href={itemHref(item)}
					icon={isLetter ? faEnvelope : faQuestionCircle}
					iconColor={isLetter ? 'text-blue-600' : 'text-purple-600'}
				>
					{#snippet title()}
						{#if item.itemType === 'letter'}
							{letterLabel(item.letter_type, item.title)}
						{:else}
							{item.question}
						{/if}
					{/snippet}

					{#snippet badges()}
						{#if item.itemType === 'letter'}
							<span
								class="ml-2 rounded-full px-2 py-0.5 align-middle text-xs font-normal capitalize {item.status ===
								'ready'
									? 'bg-[var(--dash-success-light)] text-[var(--dash-success)]'
									: item.status === 'sent'
										? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400'
										: 'bg-[var(--dash-bg)] text-[var(--dash-text-muted)]'}"
							>
								{item.status}
							</span>
						{/if}
					{/snippet}

					{#snippet subtitle()}
						{@const date = formatDate(item.date_updated || item.date_created)}
						<span class="truncate">{item.application.job?.title || 'Unknown Position'}</span>
						{#if date}
							<span class="text-[var(--dash-text-muted)]">•</span>
							<span>{date}</span>
						{/if}
					{/snippet}

					{#snippet meta()}
						{#if item.itemType === 'question'}
							<EntryMeta counts={[]} missing={item.answer ? null : 'Not answered yet'} />
						{/if}
					{/snippet}
				</ItemCard>
			{/each}
		</div>
	{/if}
</div>
