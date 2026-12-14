<script lang="ts">
	/*
	 * Every filter and page link comes from filterUrl(), which resolves the
	 * route itself and appends the query. The rule does not follow a function
	 * call, so it reports the call sites even though the route is resolved.
	 */
	import type { PageData } from './$types';
	import { resolve } from '$app/paths';
	import { page as appPage } from '$app/state';
	import Card from '../../components/Card.svelte';

	let { data }: { data: PageData } = $props();

	const kindLabels: Record<string, string> = {
		admin: 'Admin pages',
		as_user: 'As a user',
		staff: 'Staff rights'
	};

	const kindColors: Record<string, string> = {
		admin: 'bg-blue-100 text-blue-700',
		as_user: 'bg-purple-100 text-purple-700',
		staff: 'bg-amber-100 text-amber-700'
	};

	let allCount = $derived(data.kindCounts.admin + data.kindCounts.as_user + data.kindCounts.staff);
	let kindTabs = $derived([
		{ value: '', label: 'All', count: allCount },
		{ value: 'admin', label: kindLabels.admin, count: data.kindCounts.admin },
		{ value: 'as_user', label: kindLabels.as_user, count: data.kindCounts.as_user },
		{ value: 'staff', label: kindLabels.staff, count: data.kindCounts.staff }
	]);

	// The account's own timezone, as everywhere else in the app, so the server
	// and the browser print the same minute.
	let timezone = $derived((appPage.data.userTimezone as string | null) ?? undefined);

	function formatWhen(value: Date | string): string {
		return new Date(value).toLocaleString('en-GB', {
			day: 'numeric',
			month: 'short',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
			timeZone: timezone
		});
	}

	function filterUrl(change: { kind?: string; admin?: string; target?: string; page?: number }) {
		const next = {
			kind: data.filter.kind ?? '',
			admin: data.filter.adminUserId ?? '',
			target: data.filter.targetUserId ?? '',
			page: '',
			...Object.fromEntries(Object.entries(change).map(([k, v]) => [k, v ? String(v) : '']))
		};
		const query = new URLSearchParams(
			Object.entries(next).filter(([, v]) => v !== '' && v !== '1')
		).toString();
		return `${resolve('/(app)/admin/access-log')}${query ? `?${query}` : ''}`;
	}

	function who(account: {
		name: string | null;
		email: string | null;
		erased: boolean;
		id: string;
	}) {
		if (account.erased) return `a deleted account (${account.id.slice(0, 14)})`;
		return account.name || account.email || `account ${account.id.slice(0, 8)}`;
	}
</script>

<svelte:head>
	<title>Admin access - Admin - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<div class="space-y-2">
		<h2 class="text-xl font-bold text-[var(--dash-text)]">Admin access</h2>
		<p class="max-w-3xl text-sm text-[var(--dash-text-secondary)]">
			What was done with admin and staff rights: every request to these admin pages, every request
			made while an account was open as its user, and staff rights used on a job, a support ticket
			or an import that was not the viewer's own. A row is written before the request runs. Nothing
			here can be changed or removed{#if data.retentionDays > 0}; a row is deleted after {data.retentionDays}
				days{/if}. The same read repeated within five minutes, from the same address and browser, is
			one row.
		</p>
	</div>

	<div class="flex flex-wrap gap-2">
		{#each kindTabs as tab (tab.value)}
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href={filterUrl({ kind: tab.value })}
				class="rounded-lg border px-3 py-1.5 text-sm transition-colors {(data.filter.kind ?? '') ===
				tab.value
					? 'border-[var(--dash-primary)] bg-[var(--dash-primary)]/10 font-medium text-[var(--dash-primary)]'
					: 'border-[var(--dash-border)] text-[var(--dash-text-secondary)] hover:border-[var(--dash-text-muted)]'}"
			>
				{tab.label}
				<span class="ml-1 text-xs opacity-70">{tab.count}</span>
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		{/each}
	</div>

	{#if data.filter.adminUserId || data.filter.targetUserId}
		<p class="text-sm text-[var(--dash-text-secondary)]">
			Showing only
			{#if data.filter.adminUserId}what one admin did{/if}{#if data.filter.adminUserId && data.filter.targetUserId},
			{/if}
			{#if data.filter.targetUserId}what concerned one account{/if}.
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href={filterUrl({ admin: '', target: '' })}
				class="text-[var(--dash-primary)] hover:underline"
			>
				Show everything
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</p>
	{/if}

	{#if data.rows.length === 0}
		<Card padding="lg">
			<p class="py-8 text-center text-sm text-[var(--dash-text-muted)]">Nothing recorded.</p>
		</Card>
	{:else}
		<Card padding="none">
			<div class="overflow-x-auto">
				<table class="w-full text-left text-sm">
					<thead class="border-b border-[var(--dash-border)] text-xs text-[var(--dash-text-muted)]">
						<tr>
							<th class="px-3 py-2 font-medium">When</th>
							<th class="px-3 py-2 font-medium">Who</th>
							<th class="px-3 py-2 font-medium">What</th>
							<th class="px-3 py-2 font-medium">Whose</th>
							<th class="px-3 py-2 font-medium">From</th>
						</tr>
					</thead>
					<tbody>
						{#each data.rows as row (row.id)}
							<tr class="border-b border-[var(--dash-border)] align-top last:border-b-0">
								<td class="px-3 py-2 whitespace-nowrap text-[var(--dash-text-secondary)]">
									{formatWhen(row.created_at)}
								</td>
								<td class="px-3 py-2">
									<!-- eslint-disable svelte/no-navigation-without-resolve -->
									<a
										href={filterUrl({ admin: row.admin.id })}
										class="text-[var(--dash-text)] hover:underline"
										title="Only what this admin did"
									>
										{who(row.admin)}
									</a>
									<!-- eslint-enable svelte/no-navigation-without-resolve -->
								</td>
								<td class="px-3 py-2">
									<span class="mr-1.5 rounded px-1.5 py-0.5 text-xs {kindColors[row.kind] ?? ''}">
										{kindLabels[row.kind] ?? row.kind}
									</span>
									<span class="text-[var(--dash-text)]">{row.what}</span>
									<div class="mt-0.5 font-mono text-xs break-all text-[var(--dash-text-muted)]">
										{row.method}
										{row.path}{row.query ? `?${row.query}` : ''}
									</div>
								</td>
								<td class="px-3 py-2">
									{#if row.target}
										<!-- eslint-disable svelte/no-navigation-without-resolve -->
										<a
											href={filterUrl({ target: row.target.id })}
											class="text-[var(--dash-text)] hover:underline"
											title="Only what concerned this account"
										>
											{who(row.target)}
										</a>
										<!-- eslint-enable svelte/no-navigation-without-resolve -->
									{:else}
										<span class="text-[var(--dash-text-muted)]">&ndash;</span>
									{/if}
								</td>
								<td
									class="px-3 py-2 font-mono text-xs whitespace-nowrap text-[var(--dash-text-muted)]"
									title={row.user_agent ?? ''}
								>
									{row.ip_address ?? ''}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</Card>

		{#if data.totalPages > 1}
			<div class="flex items-center justify-center gap-2 pt-2">
				{#if data.page > 1}
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={filterUrl({ page: data.page - 1 })}
						class="rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-text-muted)]"
					>
						Previous
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/if}
				<span class="text-sm text-[var(--dash-text-muted)]">
					Page {data.page} of {data.totalPages}
				</span>
				{#if data.page < data.totalPages}
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={filterUrl({ page: data.page + 1 })}
						class="rounded-lg border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-text-muted)]"
					>
						Next
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/if}
			</div>
		{/if}
	{/if}
</div>
