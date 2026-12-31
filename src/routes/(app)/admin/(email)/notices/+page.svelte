<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { refreshAll } from '$app/navigation';
	import Card from '../../../components/Card.svelte';
	import NoticeCard from './NoticeCard.svelte';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// The mails go out after the button has answered.
	$effect(() => {
		if (!data.notices.some((notice) => notice.status === 'sending')) return;
		const timer = setInterval(() => void refreshAll(), 2000);
		return () => clearInterval(timer);
	});
</script>

<svelte:head>
	<title>To everyone - Email - Admin - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	{#each data.notices as notice (notice.key)}
		<NoticeCard {notice} result={form?.key === notice.key ? form : null} />
	{:else}
		<Card padding="lg">
			<p class="py-8 text-center text-sm text-[var(--dash-text-muted)]">
				No message is waiting for you.
			</p>
		</Card>
	{/each}
</div>
