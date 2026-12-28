<script lang="ts">
	/*
	 * Nav item hrefs come from the nav definition, already resolved there.
	 * This component only renders what it is handed, so the rule has nothing
	 * to check.
	 */
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { SvelteSet } from 'svelte/reactivity';
	import { sidebarState, overlayState } from './sidebar-state.svelte';
	import { feedbackState } from './feedback-state.svelte';
	import { agentChatState } from './agent-chat-state.svelte';
	import { jobsView, restoreJobsView } from './jobs-view.svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faBars,
		faBinoculars,
		faBriefcase,
		faBuilding,
		faChartBar,
		faChartLine,
		faChevronDown,
		faChevronRight,
		faClipboardList,
		faCog,
		faCommentDots,
		faComments,
		faCompass,
		faCrosshairs,
		faDiagramProject,
		faEnvelope,
		faExchangeAlt,
		faFileAlt,
		faGlobe,
		faHistory,
		faHome,
		faImages,
		faLink,
		faNewspaper,
		faMoneyBillWave,
		faPalette,
		faPaperPlane,
		faPlug,
		faUserShield,
		faRobot,
		faSearch,
		faShieldAlt,
		faSliders,
		faTimes,
		faTriangleExclamation,
		faBolt,
		faUser,
		faUserSlash,
		faUsers,
		faUserTie,
		faWrench
	} from '@fortawesome/free-solid-svg-icons';
	import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';

	const planIcons: Record<string, { icon: IconDefinition; color: string; activeColor: string }> = {
		explorer: { icon: faCompass, color: 'text-green-500', activeColor: 'text-green-200' },
		seeker: { icon: faBinoculars, color: 'text-blue-500', activeColor: 'text-blue-200' },
		hunter: { icon: faCrosshairs, color: 'text-amber-500', activeColor: 'text-amber-200' },
		contractor: { icon: faBuilding, color: 'text-purple-500', activeColor: 'text-purple-200' }
	};

	import { extraUsageEuros, usageBar } from '#lib/usage-bar.ts';
	import type { CreditBalance } from '#lib/server/billing/credits.ts';
	import type { PaymentIssue } from '#lib/server/billing/subscription.ts';

	let {
		creditBalance,
		paymentIssue = null
	}: { creditBalance?: CreditBalance; paymentIssue?: PaymentIssue | null } = $props();

	let planIcon = $derived(planIcons[creditBalance?.plan ?? 'explorer'] ?? planIcons.explorer);
	let planLabel = $derived((creditBalance?.plan ?? 'Free').replace(/^./, (c) => c.toUpperCase()));

	interface MenuItem {
		label: string;
		href: string;
		icon: IconDefinition;
		children?: MenuItem[];
		alsoActiveFor?: string[];
		/** Admin only: the heading this link sits under. */
		group?: string;
	}

	const baseMenuItems: MenuItem[] = [
		{
			label: 'Overview',
			href: '/home',
			icon: faHome
		},
		{
			label: 'Job Search',
			href: '/jobs',
			icon: faSearch,
			children: [
				// One list, not one item per way of looking at it: Top matches, All,
				// Saved and Not interested are tabs on the page, and this link opens
				// the one used last, with its filters (jobs-view.svelte.ts).
				{
					label: 'Jobs',
					href: '/jobs',
					icon: faBriefcase
				},
				{
					label: 'Job Import',
					href: '/jobs/import',
					icon: faRobot
				},
				// Beside the list rather than a tab of Job Import: what counts as a
				// match decides what the list, Home and the digest show, not what
				// gets imported. The route keeps its old path.
				{
					label: 'Match Config',
					href: '/jobs/import/config',
					icon: faSliders
				}
			]
		},
		{
			label: 'Applying',
			href: '/applications',
			icon: faPaperPlane,
			children: [
				{
					label: 'Applications',
					href: '/applications/active',
					icon: faPaperPlane
				},
				{
					label: 'Salary Prep',
					href: '/applications/salary',
					icon: faMoneyBillWave
				}
				// Interview Prep was here. Its cheat sheets are a tab of Profile Data
				// now, and its stories sit on the roles and projects they are about:
				// the applicant's own material, not one application's.
			]
		},
		{
			label: 'Profile',
			href: '/profile',
			icon: faUser,
			children: [
				{
					label: 'Profile Data',
					href: '/profile/edit',
					icon: faUserTie,
					alsoActiveFor: [
						'/profile/about',
						'/profile/work-experience',
						'/profile/education',
						'/profile/skills',
						'/profile/side-projects',
						// No tab of its own: a story's editor, opened from its role or project.
						'/profile/stories',
						'/profile/cheat-sheets',
						'/profile/languages',
						'/profile/references',
						'/profile/certificates',
						'/profile/business'
					]
				},
				{
					label: 'Resumes & CVs',
					href: '/profile/resume',
					icon: faFileAlt
				},
				// A third rendering of the same profile, beside the other two
				// rather than under Data & Settings: what it produces is a
				// document for an audience, not configuration.
				{
					label: 'Portfolio Site',
					href: '/profile/portfolio',
					icon: faGlobe
				},
				// The portfolio's blog: the applicant's own writing about their work.
				{
					label: 'Posts',
					href: '/profile/posts',
					icon: faNewspaper
				},
				// Every picture the profile shows or a platform asks for, with its
				// original: the slots on the profile pick from here.
				{
					label: 'Media',
					href: '/profile/media',
					icon: faImages
				},
				{
					label: 'Share Links',
					href: '/profile/share',
					icon: faLink
				}
			]
		},
		{
			label: 'Data & Settings',
			href: '/data',
			icon: faCog,
			children: [
				{
					label: 'Import & Export',
					href: '/data/profile-import',
					icon: faExchangeAlt,
					alsoActiveFor: ['/data/profile-export', '/data/settings-import', '/data/settings-export']
				},
				{
					label: 'Profile Settings',
					href: '/data/settings',
					icon: faWrench
				},
				// A notification setting, so here; the route stays under Job Import.
				{
					label: 'Email Digest',
					href: '/jobs/import/notifications',
					icon: faEnvelope
				},
				// What they have told the assistant to keep to. Beside the settings
				// rather than under Profile: it shapes what gets written for them, it
				// is not material they apply with.
				{
					label: 'Directives',
					href: '/data/directives',
					icon: faClipboardList
				},
				{
					label: 'Recent Changes',
					// The route keeps its old name: MCP tool results hand agents
					// `/data/ai-changes#request-N` links, and some are already in
					// transcripts. What changed is what the page holds, not where it is.
					href: '/data/ai-changes',
					icon: faHistory
				},
				{
					label: 'Connected Apps',
					href: '/data/connected-apps',
					icon: faPlug
				},
				{
					label: 'Privacy',
					href: '/data/privacy',
					icon: faUserShield
				}
			]
		}
	];

	// Grouped under headings rather than nested folders: Admin is already one
	// collapsible level, and a second would put a click in front of every page.
	// A page that is a view of another one (feeds and discovery of the
	// platforms, sent beside received mail) is a tab there, not a link here.
	const adminMenuItems: MenuItem[] = [
		{
			label: 'Admin',
			href: '/admin',
			icon: faShieldAlt,
			children: [
				{ group: 'People', label: 'Users', href: '/admin/users', icon: faUsers },
				{ group: 'People', label: 'Demo Links', href: '/admin/demo-links', icon: faLink },
				{ group: 'People', label: 'Support', href: '/admin/feedback', icon: faCommentDots },
				{
					group: 'People',
					label: 'Post Reports',
					href: '/admin/post-reports',
					icon: faNewspaper
				},
				{
					group: 'People',
					label: 'Removal Requests',
					href: '/admin/removals',
					icon: faUserSlash
				},
				{
					group: 'Job sourcing',
					label: 'Job Platforms',
					href: '/admin/job-platforms',
					icon: faBriefcase
				},
				{ group: 'Job sourcing', label: 'Import Runs', href: '/admin/scraper', icon: faSearch },
				{
					group: 'Job sourcing',
					label: 'Scraper Agent',
					href: '/admin/scraper-agent',
					icon: faRobot
				},
				{ group: 'Matching', label: 'Matcher', href: '/admin/matcher', icon: faChartBar },
				{
					group: 'Matching',
					label: 'Skill Ontology',
					href: '/admin/skill-ontology',
					icon: faDiagramProject
				},
				{ group: 'Records', label: 'AI Chats', href: '/admin/ai-chats', icon: faComments },
				{
					group: 'Records',
					label: 'Email',
					href: '/admin/inbox',
					icon: faEnvelope,
					alsoActiveFor: ['/admin/emails']
				},
				{ group: 'Records', label: 'Files', href: '/admin/files', icon: faFileAlt },
				{
					group: 'Records',
					label: 'Admin Access',
					href: '/admin/access-log',
					icon: faClipboardList
				},
				{ group: 'System', label: 'Costs', href: '/admin/costs', icon: faChartLine },
				{ group: 'System', label: 'Design', href: '/admin/design', icon: faPalette }
			]
		}
	];

	let isAdmin = $derived((page.data.user as { is_admin?: boolean })?.is_admin ?? false);

	let menuItems = $derived(baseMenuItems);

	let mobileMenuOpen = $derived(sidebarState.mobileOpen);
	// A SvelteSet, mutated in place: `$state` does not proxy a Set, which is why
	// this used to reassign a fresh copy after every change.
	const expandedSections = new SvelteSet<string>();
	let lastPath = $state('');

	/**
	 * Whether a link's href covers the current page: the same path (and, for an
	 * href with a query, the same values for its params), or a page below it.
	 */
	function hrefCovers(href: string, currentPath: string, currentSearch: string): boolean {
		const [hrefPath, hrefSearch] = href.split('?');

		// Application detail pages (/applications/123/...) belong to Applications.
		if (href === '/applications/active' && /^\/applications\/\d+/.test(currentPath)) {
			return true;
		}

		if (hrefSearch) {
			if (currentPath !== hrefPath) return false;
			const currentParams = new URLSearchParams(currentSearch);
			for (const [key, value] of new URLSearchParams(hrefSearch)) {
				if (currentParams.get(key) !== value) return false;
			}
			return true;
		}

		return currentPath === hrefPath || currentPath.startsWith(hrefPath + '/');
	}

	/**
	 * The one link the current page belongs to: of the links that cover it, the
	 * one with the longest path. So /jobs/import/config is Match Config's, not
	 * Job Import's, and /jobs/import/tasks/5 is Job Import's, not Jobs'.
	 */
	let activeHref = $derived.by(() => {
		const currentPath = page.url.pathname;
		const currentSearch = page.url.search;
		const allItems = isAdmin ? [...menuItems, ...adminMenuItems] : menuItems;
		let best: { href: string; length: number } | null = null;
		for (const item of allItems.flatMap((i) => i.children ?? [i])) {
			for (const candidate of [item.href, ...(item.alsoActiveFor ?? [])]) {
				if (!hrefCovers(candidate, currentPath, currentSearch)) continue;
				const length = candidate.split('?')[0].length;
				if (!best || length > best.length) best = { href: item.href, length };
			}
		}
		return best?.href ?? null;
	});

	let profileId = $derived<number | undefined>(page.data.selectedProfile?.id);
	$effect(() => {
		restoreJobsView(profileId);
	});

	// Auto-expand the section holding the active item, but only on navigation
	$effect(() => {
		const currentHref = page.url.pathname + page.url.search;
		if (currentHref === lastPath) return;
		lastPath = currentHref;

		const allItems = isAdmin ? [...menuItems, ...adminMenuItems] : menuItems;
		for (const item of allItems) {
			if (item.children?.some((child) => child.href === activeHref)) {
				expandedSections.add(item.label);
			}
		}
	});

	function toggleSection(label: string) {
		if (expandedSections.has(label)) {
			expandedSections.delete(label);
		} else {
			expandedSections.add(label);
		}
	}

	function isActive(href: string): boolean {
		return href === activeHref;
	}

	function isChildActive(item: MenuItem): boolean {
		if (!item.children) return false;
		return item.children.some((child) => isActive(child.href));
	}

	function closeMobileMenu() {
		sidebarState.mobileOpen = false;
		overlayState.onclose = null;
	}

	function toggleMobileMenu() {
		if (sidebarState.mobileOpen) {
			closeMobileMenu();
			return;
		}
		// Close any open header dropdown first
		overlayState.onclose?.();
		sidebarState.mobileOpen = true;
		overlayState.onclose = closeMobileMenu;
	}
</script>

<!-- Mobile menu button -->
<button
	type="button"
	onclick={toggleMobileMenu}
	class="fixed right-4 bottom-4 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--dash-primary)] text-white shadow-lg transition-colors hover:bg-[var(--dash-primary-hover)] lg:hidden"
	aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
>
	<!-- Two icons, since the component does not redraw when its icon changes -->
	{#if mobileMenuOpen}
		<FontAwesomeIcon icon={faTimes} class="h-6 w-6" />
	{:else}
		<FontAwesomeIcon icon={faBars} class="h-6 w-6" />
	{/if}
</button>

<!-- The assistant, above the menu button for as long as the menu is open: in
     reach on a phone, without a second button over every page. Desktop has
     AgentChat's launcher. -->
{#if mobileMenuOpen}
	<button
		type="button"
		onclick={() => {
			closeMobileMenu();
			agentChatState.open = true;
		}}
		class="fixed right-4 bottom-[5.25rem] z-50 flex h-11 items-center gap-2 rounded-full bg-[var(--dash-primary)] px-4 text-sm font-medium text-white shadow-lg transition-colors hover:bg-[var(--dash-primary-hover)] lg:hidden"
		aria-label="Ask your assistant"
	>
		<FontAwesomeIcon icon={faRobot} class="h-4 w-4" />
		Ask
	</button>
{/if}

<!-- Sidebar -->
<aside
	class="
    fixed left-0 z-40 w-56 transform border-r border-[var(--dash-border)] bg-[var(--dash-card)] transition-transform duration-200 ease-in-out
    lg:translate-x-0 {mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}
  "
	style="top: calc(65px + var(--imp-offset, 0px)); height: calc(100vh - 65px - var(--imp-offset, 0px))"
>
	<nav class="h-full overflow-y-auto p-3 pb-16">
		<ul class="space-y-1">
			{#each menuItems as item (item.label)}
				{#if item.children}
					<!-- Section with children -->
					<li>
						<button
							type="button"
							onclick={() => toggleSection(item.label)}
							class="
                  flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors {isChildActive(
								item
							)
								? 'bg-[var(--dash-primary)]/10 text-[var(--dash-primary)]'
								: 'text-[var(--dash-text)] hover:bg-[var(--dash-bg)]'}
                "
						>
							<div class="flex items-center gap-2">
								<FontAwesomeIcon icon={item.icon} class="h-4 w-4" />
								<span class="font-medium">{item.label}</span>
							</div>
							{#if expandedSections.has(item.label)}
								<FontAwesomeIcon icon={faChevronDown} class="h-3 w-3" />
							{:else}
								<FontAwesomeIcon icon={faChevronRight} class="h-3 w-3" />
							{/if}
						</button>

						{#if expandedSections.has(item.label)}
							<ul class="mt-1 ml-4 space-y-1 border-l border-[var(--dash-border)] pl-4">
								{#each item.children as child (child.label)}
									<li>
										<!-- eslint-disable svelte/no-navigation-without-resolve -->
										<a
											href={child.href === '/jobs' ? jobsView.href : child.href}
											onclick={closeMobileMenu}
											class="
                          flex items-center gap-2 rounded-lg px-2.5 py-1.5 transition-colors {isActive(
												child.href
											)
												? 'bg-[var(--dash-primary)] text-white'
												: 'text-[var(--dash-text-secondary)] hover:bg-[var(--dash-bg)] hover:text-[var(--dash-text)]'}
                        "
										>
											<FontAwesomeIcon icon={child.icon} class="h-4 w-4" />
											<span class="text-sm">{child.label}</span>
										</a>
										<!-- eslint-enable svelte/no-navigation-without-resolve -->
									</li>
								{/each}
							</ul>
						{/if}
					</li>
				{:else}
					<!-- Single item -->
					<li>
						<!-- eslint-disable svelte/no-navigation-without-resolve -->
						<a
							href={item.href}
							onclick={closeMobileMenu}
							class="
                  flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors {isActive(
								item.href
							)
								? 'bg-[var(--dash-primary)] text-white'
								: 'text-[var(--dash-text)] hover:bg-[var(--dash-bg)]'}
                "
						>
							<FontAwesomeIcon icon={item.icon} class="h-4 w-4" />
							<span class="font-medium">{item.label}</span>
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</li>
				{/if}
			{/each}
		</ul>

		<!-- Plan & Usage -->
		<div class="mt-3 border-t border-[var(--dash-border)] pt-3">
			<a
				href={resolve('billing')}
				onclick={closeMobileMenu}
				class="
          flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors {page.url.pathname.startsWith(
					'/billing'
				)
					? 'bg-[var(--dash-primary)] text-white'
					: 'text-[var(--dash-text)] hover:bg-[var(--dash-bg)]'}
        "
			>
				<FontAwesomeIcon
					icon={planIcon.icon}
					class="h-4 w-4 {page.url.pathname.startsWith('/billing')
						? planIcon.activeColor
						: planIcon.color}"
				/>
				<span class="font-medium">{planLabel} Plan</span>
			</a>
			{#if paymentIssue}
				<a
					href={resolve('billing')}
					onclick={closeMobileMenu}
					class="mx-2.5 mt-1 flex items-center gap-1.5 text-xs font-medium text-red-600 hover:underline"
					title="Your last payment failed. Update your card on the billing page."
				>
					<FontAwesomeIcon icon={faTriangleExclamation} class="h-3 w-3" />
					Payment failed
				</a>
			{/if}
			{#if creditBalance}
				<!-- The plan's allowance, and once that is used up the extra usage left,
				     under it with a bar of its own. -->
				{@const bar = usageBar(creditBalance)}
				{@const extraLeft = extraUsageEuros(creditBalance.extra, creditBalance.creditsPerEuro)}
				{@const daysLeft = creditBalance.periodEnd
					? Math.max(
							0,
							Math.ceil((new Date(creditBalance.periodEnd).getTime() - Date.now()) / 86400000)
						)
					: null}
				<a
					href={resolve('billing')}
					onclick={closeMobileMenu}
					class="group mx-2.5 mt-1.5 block"
					title="{bar.onExtra
						? `Plan used up, ${extraLeft} extra usage left`
						: `${bar.usedPct}% used`}{daysLeft != null ? ` · plan resets in ${daysLeft}d` : ''}"
				>
					<div
						class="mb-1 flex items-center justify-between text-[10px] text-[var(--dash-text-secondary)]"
					>
						<span>{bar.onExtra ? 'Plan used up' : `${bar.usedPct}% used`}</span>
						{#if daysLeft != null}<span>resets in {daysLeft}d</span>{/if}
					</div>
					{#if bar.onExtra}
						<div class="h-1 rounded-full bg-[var(--dash-text-muted)] opacity-50"></div>
						<div class="mt-2 mb-1 flex items-center justify-between text-[10px]">
							<span class="font-semibold text-[var(--dash-primary)]">
								<FontAwesomeIcon icon={faBolt} class="mr-0.5 h-2 w-2" />
								On extra usage
							</span>
							<span class="font-medium text-[var(--dash-text)]">{extraLeft} left</span>
						</div>
					{/if}
					<div class="h-1 overflow-hidden rounded-full bg-[var(--dash-border)]">
						<div
							class="h-full rounded-full transition-all {bar.color}"
							style="width: {bar.width}%"
						></div>
					</div>
				</a>
			{/if}
		</div>

		<!-- Feedback button -->
		<div class="mt-4 border-t border-[var(--dash-border)] pt-3">
			<button
				type="button"
				onclick={() => {
					feedbackState.open = true;
					feedbackState.minimized = false;
					closeMobileMenu();
				}}
				class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-[var(--dash-primary)] transition-colors hover:bg-[var(--dash-primary)]/10"
			>
				<FontAwesomeIcon icon={faCommentDots} class="h-4 w-4" />
				<span>Send Feedback</span>
			</button>
		</div>

		<!-- Admin section -->
		{#if isAdmin}
			{@const adminItem = adminMenuItems[0]}
			<div class="mt-3 border-t border-amber-500/30 pt-3">
				<button
					type="button"
					onclick={() => toggleSection(adminItem.label)}
					class="
            flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors {isChildActive(
						adminItem
					)
						? 'bg-amber-500/15 text-amber-500'
						: 'text-amber-500/70 hover:bg-amber-500/10 hover:text-amber-500'}
          "
				>
					<div class="flex items-center gap-2">
						<FontAwesomeIcon icon={adminItem.icon} class="h-4 w-4" />
						<span class="font-medium">{adminItem.label}</span>
					</div>
					{#if expandedSections.has(adminItem.label)}
						<FontAwesomeIcon icon={faChevronDown} class="h-3 w-3" />
					{:else}
						<FontAwesomeIcon icon={faChevronRight} class="h-3 w-3" />
					{/if}
				</button>

				{#if adminItem.children && expandedSections.has(adminItem.label)}
					<ul class="mt-1 ml-4 space-y-1 border-l border-amber-500/30 pl-4">
						{#each adminItem.children as child, i (child.label)}
							{#if child.group && child.group !== adminItem.children[i - 1]?.group}
								<li
									class="px-2.5 pt-4 pb-0.5 text-[10px] font-semibold tracking-wider text-amber-500/50 uppercase"
								>
									{child.group}
								</li>
							{/if}
							<li>
								<!-- eslint-disable svelte/no-navigation-without-resolve -->
								<a
									href={child.href}
									onclick={closeMobileMenu}
									class="
                    flex items-center gap-2 rounded-lg px-2.5 py-1.5 transition-colors {isActive(
										child.href
									)
										? 'bg-amber-500 text-white'
										: 'text-amber-500/60 hover:bg-amber-500/10 hover:text-amber-500'}
                  "
								>
									<FontAwesomeIcon icon={child.icon} class="h-4 w-4" />
									<span class="text-sm">{child.label}</span>
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		{/if}
	</nav>
</aside>
