<script lang="ts">
	/*
	 * The link is stored on the notification row, written when it was created.
	 * This component only renders what it is handed, so the rule has nothing
	 * to check.
	 *
	 * One entry is not a row: while an admin or staff flag is withheld for want
	 * of two-step sign-in (auth/second-factor.ts), a pinned entry says so. It is
	 * a state of the account rather than something that happened, so it has no
	 * read state, counts on the badge until two-step is on, and "Mark all read"
	 * leaves it be. Nothing stores it, so nothing has to clear it.
	 */
	import { live, announceChange } from '#lib/components/live-updates.svelte.ts';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faBell,
		faCheck,
		faCommentDots,
		faDesktop,
		faAddressBook,
		faShieldHalved
	} from '@fortawesome/free-solid-svg-icons';
	import HeaderDropdown from './HeaderDropdown.svelte';

	interface Notification {
		id: number;
		type: string;
		title: string;
		message: string | null;
		link: string | null;
		read_at: string | null;
		created_at: string;
	}

	let {
		unreadCount = 0,
		rightsWithheld = false
	}: { unreadCount?: number; rightsWithheld?: boolean } = $props();

	let dropdown: HeaderDropdown;
	let notifications = $state<Notification[]>([]);
	let loading = $state(false);
	// Two sources say how many are unread: the layout, on every navigation, and
	// the live poll, while the page sits open (another tab read one, or an agent
	// filed a request). Whichever answered last stands. The optimistic writes
	// below hold until the next of either.
	let localUnread = $derived(unreadCount);
	$effect(() => {
		if (live.stamp) localUnread = live.stamp.unread;
	});
	let badgeCount = $derived(localUnread + (rightsWithheld ? 1 : 0));

	// A list already opened follows too, so a dropdown left open in this tab
	// does not go on showing as unread what another tab has read.
	let listed = false;
	let seenStamp: string | undefined;
	$effect(() => {
		const stamp = live.stamp?.notifications;
		if (stamp === undefined) return;
		const moved = seenStamp !== undefined && stamp !== seenStamp;
		seenStamp = stamp;
		if (moved && listed) void loadNotifications(true);
	});

	async function loadNotifications(quietly = false) {
		if (!quietly) loading = true;
		try {
			const res = await fetch('/api/notifications');
			if (res.ok) {
				const data = await res.json();
				notifications = data.notifications;
				listed = true;
			}
		} catch {
			// silent
		} finally {
			loading = false;
		}
	}

	async function markAllRead() {
		await fetch('/api/notifications', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ action: 'readAll' })
		});
		notifications = notifications.map((n) => ({ ...n, read_at: new Date().toISOString() }));
		localUnread = 0;
		await announceChange();
	}

	async function markRead(id: number) {
		await fetch('/api/notifications', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ action: 'read', id })
		});
		notifications = notifications.map((n) =>
			n.id === id ? { ...n, read_at: new Date().toISOString() } : n
		);
		localUnread = Math.max(0, localUnread - 1);
		await announceChange();
	}

	function formatTime(date: string): string {
		const d = new Date(date);
		const now = new Date();
		const diffMs = now.getTime() - d.getTime();
		const diffMin = Math.floor(diffMs / 60000);
		if (diffMin < 1) return 'just now';
		if (diffMin < 60) return `${diffMin}m ago`;
		const diffHours = Math.floor(diffMin / 60);
		if (diffHours < 24) return `${diffHours}h ago`;
		const diffDays = Math.floor(diffHours / 24);
		if (diffDays < 7) return `${diffDays}d ago`;
		return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
	}

	const typeIcons: Record<string, typeof faBell> = {
		feedback_reply: faCommentDots,
		device_share: faDesktop,
		contact_request: faAddressBook
	};
</script>

<HeaderDropdown
	bind:this={dropdown}
	width="w-80"
	onopen={() => loadNotifications()}
	label={badgeCount > 0 ? `Notifications, ${badgeCount} new` : 'Notifications'}
>
	{#snippet trigger()}
		<div class="relative rounded-lg p-2 transition-colors hover:bg-white/10">
			<FontAwesomeIcon icon={faBell} class="h-5 w-5 text-[var(--dash-chrome-text)]" />
			{#if badgeCount > 0}
				<span
					class="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white"
				>
					{badgeCount > 99 ? '99+' : badgeCount}
				</span>
			{/if}
		</div>
	{/snippet}

	<!-- Header -->
	<div class="flex items-center justify-between border-b border-[var(--dash-border)] px-4 py-3">
		<span class="text-sm font-medium text-[var(--dash-text)]">Notifications</span>
		{#if localUnread > 0}
			<button
				type="button"
				onclick={markAllRead}
				class="flex items-center gap-1 text-xs text-[var(--dash-primary)] transition-colors hover:text-[var(--dash-primary-hover)]"
			>
				<FontAwesomeIcon icon={faCheck} class="h-3 w-3" />
				Mark all read
			</button>
		{/if}
	</div>

	<!-- Notification list -->
	<div class="max-h-80 overflow-y-auto">
		{#if rightsWithheld}
			<a
				href="{resolve('/(app)/settings')}#two-step"
				onclick={() => dropdown.close()}
				class="flex items-start gap-3 border-b border-[var(--dash-warning-border)] bg-[var(--dash-warning-light)] px-4 py-3 transition-colors"
			>
				<div class="mt-0.5 flex-shrink-0">
					<FontAwesomeIcon icon={faShieldHalved} class="h-4 w-4 text-[var(--dash-warning)]" />
				</div>
				<div class="min-w-0 flex-1">
					<p class="text-sm font-medium text-[var(--dash-text)]">Turn on two-step sign-in</p>
					<p class="mt-0.5 text-xs text-[var(--dash-text-muted)]">
						Your admin and staff rights are off until this account signs in with two steps.
					</p>
				</div>
			</a>
		{/if}
		{#if loading}
			<div class="px-4 py-8 text-center text-sm text-[var(--dash-text-muted)]">Loading...</div>
		{:else if notifications.length === 0 && !rightsWithheld}
			<div class="px-4 py-8 text-center text-sm text-[var(--dash-text-muted)]">
				No notifications
			</div>
		{:else}
			{#each notifications as n (n.id)}
				{@const isUnread = !n.read_at}
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<a
					href={n.link || '#'}
					onclick={() => {
						if (isUnread) markRead(n.id);
						dropdown.close();
					}}
					class="flex items-start gap-3 border-b border-[var(--dash-border)] px-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--dash-bg)] {isUnread
						? 'bg-[var(--dash-primary)]/5'
						: ''}"
				>
					<div class="mt-0.5 flex-shrink-0">
						<FontAwesomeIcon
							icon={typeIcons[n.type] || faBell}
							class="h-4 w-4 {isUnread
								? 'text-[var(--dash-primary)]'
								: 'text-[var(--dash-text-muted)]'}"
						/>
					</div>
					<div class="min-w-0 flex-1">
						<p class="text-sm text-[var(--dash-text)] {isUnread ? 'font-medium' : ''}">{n.title}</p>
						{#if n.message}
							<p class="mt-0.5 line-clamp-2 text-xs text-[var(--dash-text-muted)]">{n.message}</p>
						{/if}
						<p class="mt-1 text-xs text-[var(--dash-text-muted)]">{formatTime(n.created_at)}</p>
					</div>
					{#if isUnread}
						<div class="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-[var(--dash-primary)]"></div>
					{/if}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{/each}
		{/if}
	</div>
</HeaderDropdown>
