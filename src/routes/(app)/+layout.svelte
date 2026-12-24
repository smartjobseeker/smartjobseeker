<script lang="ts">
	import type { LayoutData } from './$types';
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import {
		flushPendingSaves,
		hasFailedSaves,
		hasPendingSaves
	} from '#lib/components/auto-save.svelte.ts';
	import {
		appliedChangeEpoch,
		appliedChangeWaiting,
		followAppliedChange,
		remountForAppliedChange
	} from '#lib/components/applied-change.svelte.ts';
	import { followsAppliedChanges } from '#lib/components/applied-change-editors.ts';
	import {
		onLiveChange,
		refreshLive,
		startLiveUpdates
	} from '#lib/components/live-updates.svelte.ts';
	import DashboardHeader from './components/DashboardHeader.svelte';
	import Sidebar from './components/Sidebar.svelte';
	import FeedbackWidget from './components/FeedbackWidget.svelte';
	import AgentChat from './components/AgentChat.svelte';
	import { chatCoversPage, chatPageInset } from './components/agent-chat-state.svelte';
	import { overlayState } from './components/sidebar-state.svelte';

	let { children, data }: { children: Snippet; data: LayoutData } = $props();

	// Remember this browser's user agent, language and timezone on the profile,
	// for the import browser to use. Runs once per session, and only fills in
	// what the profile does not have yet.
	onMount(() => {
		if (!data.selectedProfile?.id) return;
		const profileId = data.selectedProfile.id;
		const key = `sjs_browser_captured_${profileId}`;
		if (sessionStorage.getItem(key)) return;
		sessionStorage.setItem(key, '1');

		const browserInfo = {
			browser_language: navigator.language,
			browser_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
		};

		fetch(`/api/profile/${profileId}/browser-info`, {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(browserInfo)
		}).catch(() => {});
	});

	// Notifications and the changes feed, kept current while the tab is open
	// (see live-updates.svelte.ts).
	onMount(startLiveUpdates);

	// An agent's change approved somewhere else (another tab, a phone) reaches
	// an open editor through the stamp's `applied` part, and the editor is
	// mounted again once nothing on it is saving. See remountOnAppliedChange.
	onLiveChange('applied', () => void followAppliedChange());
	$effect(() => {
		if (appliedChangeWaiting() && !hasPendingSaves() && !hasFailedSaves()) {
			void remountForAppliedChange();
		}
	});
	// A refused save is never remounted over: that would drop what was typed.
	let changeBlockedBySave = $derived(appliedChangeWaiting() && hasFailedSaves());

	// The tab asks for the stamp every thirty seconds, so a change approved on a
	// phone could still be on its way when a field here is clicked. Ask at the
	// moment an edit starts, which is when an old value would do harm.
	let lastFocusCheck = 0;
	function checkOnFocus(event: FocusEvent) {
		const target = event.target;
		if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
		if (!target.closest('main') || !followsAppliedChanges()) return;
		if (Date.now() - lastFocusCheck < 5_000) return;
		lastFocusCheck = Date.now();
		void refreshLive();
	}

	// Auto-saved fields debounce their PATCH, so a click on the sidebar can land
	// inside that window — client-side nav doesn't blur the input first, which is
	// what normally flushes. Push everything out before the route tears down.
	beforeNavigate(() => {
		flushPendingSaves();
	});

	// Same window, but for a hard reload/close: the request can't be guaranteed
	// to finish, so flush and then let the browser ask whether to stay.
	function handleBeforeUnload(event: BeforeUnloadEvent) {
		flushPendingSaves();
		if (hasPendingSaves()) event.preventDefault();
	}

	// Mirror --imp-offset onto <body> so modals portaled out of the route subtree
	// (via the portalToBody action) can still read it for chrome-offset padding.
	$effect(() => {
		document.body.style.setProperty('--imp-offset', data.adminUser ? '36px' : '0px');
	});
</script>

<svelte:window onbeforeunload={handleBeforeUnload} />
<svelte:document onfocusin={checkOnFocus} />

<svelte:head>
	<title>Dashboard - Smart Job Seeker</title>
</svelte:head>

<div
	class="min-h-screen bg-[var(--dash-bg)] transition-colors"
	style:--imp-offset={data.adminUser ? '36px' : '0px'}
>
	{#if data.adminUser}
		<div
			class="fixed top-0 right-0 left-0 z-[60] flex items-center justify-between bg-purple-600 px-4 py-1.5 text-sm text-white"
		>
			<span>
				Impersonating <strong>{data.user?.name || data.user?.email}</strong>
			</span>
			<form method="POST" action="/admin/users?/stop_impersonate">
				<button
					type="submit"
					class="rounded bg-white/20 px-3 py-0.5 text-white transition-colors hover:bg-white/30"
				>
					Stop
				</button>
			</form>
		</div>
	{/if}
	<DashboardHeader
		user={data.user}
		profiles={data.profiles}
		selectedProfile={data.selectedProfile}
		unreadNotifications={data.unreadNotifications}
		rightsWithheld={data.rightsWithheld}
	/>
	<!-- Spacer for fixed header + optional impersonation banner -->
	<div style="height: calc(65px + var(--imp-offset))"></div>

	<!-- Shared overlay for sidebar and header dropdowns -->
	{#if overlayState.onclose}
		<button
			type="button"
			class="fixed inset-0 z-40 bg-black/50"
			style="top: calc(65px + var(--imp-offset))"
			onclick={() => {
				overlayState.onclose?.();
				overlayState.onclose = null;
			}}
			aria-label="Close menu"
		>
		</button>
	{/if}

	<Sidebar creditBalance={data.creditBalance} paymentIssue={data.paymentIssue} />

	<!-- The page moves over for the assistant's side panel, and is hidden but
	     kept, edits and scroll position included, while the chat has its place. -->
	<main
		class="overflow-x-clip px-4 py-5 pb-24 text-sm lg:pb-20 lg:pl-60"
		class:invisible={chatCoversPage()}
		style:padding-right={chatPageInset() ? `calc(1rem + ${chatPageInset()}px)` : undefined}
	>
		<!-- `wide` comes from a page's own load: Overview sets it when it has two
		     lists to put side by side, which 1024px is too narrow for. -->
		<div class="mx-auto {page.data.wide ? 'max-w-[88rem]' : 'max-w-5xl'}">
			{#if changeBlockedBySave}
				<div
					role="status"
					class="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-[var(--dash-warning-border)] bg-[var(--dash-warning-light)] px-4 py-2.5 text-[var(--dash-text)]"
				>
					<span class="flex-1">
						A change you approved updated this page while you were editing it, so your edit here was
						not saved.
					</span>
					<button
						type="button"
						class="rounded-md border border-[var(--dash-warning-border)] px-3 py-1 font-medium hover:bg-[var(--dash-bg)]"
						onclick={() => void remountForAppliedChange()}
					>
						Show the current version
					</button>
				</div>
			{/if}
			<!-- An editor that seeds itself from `data` once is mounted again after
			     the assistant's change is applied; see remountOnAppliedChange. -->
			{#key appliedChangeEpoch()}
				{@render children()}
			{/key}
		</div>
	</main>

	<FeedbackWidget />
	<AgentChat />
</div>
