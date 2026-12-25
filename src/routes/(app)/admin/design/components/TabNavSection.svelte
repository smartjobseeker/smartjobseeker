<script lang="ts">
	// TabNav, as a page has it and nested inside a page that has one.
	import {
		faBell,
		faBookmark,
		faBriefcase,
		faChartLine,
		faClipboardList,
		faCog,
		faFileAlt,
		faHistory,
		faMoneyBillWave,
		faUser
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import TabNav from '../../../components/TabNav.svelte';

	// TabNav demo
	let activeTab = $state('#overview');
	const tabNavTabs = [
		{ label: 'Overview', href: '#overview', icon: faClipboardList },
		{ label: 'Applications', href: '#applications', icon: faBriefcase },
		{ label: 'Analytics', href: '#analytics', icon: faChartLine },
		{ label: 'Documents', href: '#documents', icon: faFileAlt },
		{ label: 'Salary', href: '#salary', icon: faMoneyBillWave },
		{ label: 'Timeline', href: '#timeline', icon: faHistory },
		{ label: 'Settings', href: '#settings', icon: faCog },
		{ label: 'Profile', href: '#profile', icon: faUser },
		{ label: 'Notifications', href: '#notifications', icon: faBell },
		{ label: 'Bookmarks', href: '#bookmarks', icon: faBookmark }
	];
</script>

<section>
	<h2 class="mb-3 text-lg font-semibold text-[var(--dash-text)]">TabNav</h2>
	<Card padding="responsive">
		<p class="mb-4 text-xs text-[var(--dash-text-secondary)]">
			Navigation tabs with multi-row bookmark layout on small screens. Click a tab to change the
			active state.
		</p>

		<div class="space-y-5">
			<div>
				<p class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">
					10 tabs (forces multi-row on most screens)
				</p>
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="-mx-4 sm:-mx-6"
					onclick={(e) => {
						const a = (e.target as HTMLElement).closest("a[href^='#']");
						if (a) {
							e.preventDefault();
							activeTab = a.getAttribute('href') || activeTab;
						}
					}}
				>
					<TabNav tabs={tabNavTabs} isActive={(href) => href === activeTab}>
						<div class="px-4 py-4 text-sm text-[var(--dash-text-muted)] sm:px-6">
							Active tab: <strong class="text-[var(--dash-text)]">{activeTab}</strong>
						</div>
					</TabNav>
				</div>
			</div>
			<div>
				<p class="mb-2 text-xs font-medium text-[var(--dash-text-secondary)]">
					variant="nested": a tab bar inside a page that already has one
				</p>
				<!-- svelte-ignore a11y_click_events_have_key_events -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					onclick={(e) => {
						const a = (e.target as HTMLElement).closest("a[href^='#']");
						if (a) {
							e.preventDefault();
							activeTab = a.getAttribute('href') || activeTab;
						}
					}}
				>
					<TabNav
						tabs={tabNavTabs.slice(0, 5)}
						isActive={(href) => href === activeTab}
						variant="nested"
					>
						<div class="py-2 text-sm text-[var(--dash-text-muted)]">
							Active tab: <strong class="text-[var(--dash-text)]">{activeTab}</strong>
						</div>
					</TabNav>
				</div>
			</div>
		</div>
	</Card>
</section>
