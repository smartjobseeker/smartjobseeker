/**
 * The job list's filters: what is picked in the bar, and the list URL that goes with it.
 * Picking one opens that URL, and the server's load brings back the jobs.
 *
 * Call it while a component sets up: it owns effects.
 */
// The sets below are replaced, never changed in place, so plain ones are enough.
/* eslint-disable svelte/prefer-svelte-reactivity */
import { goto } from '$app/navigation';
import { SvelteSet, SvelteURLSearchParams } from 'svelte/reactivity';
import { jobsViewOf, rememberJobsFilters, rememberJobsView } from '../components/jobs-view.svelte';
import type { PageData } from './$types';

export function jobFilters(data: () => PageData, onSync: () => void) {
	const filters = $derived(data().filters);

	// Local state for form inputs — synced from server data on navigation
	let selectedStatuses = $state<Set<string>>(new Set());
	let searchInput = $state('');
	let selectedPlatforms = $state<Set<string>>(new Set());
	let selectedWorkLocations = $state<Set<string>>(new Set());
	let selectedJobTypes = $state<Set<string>>(new Set());
	let minScoreFilter = $state('');
	let datePostedFilter = $state('');
	let sortFilter = $state('');
	let payFilter = $state('');
	let openDropdown = $state<string | null>(null);

	// Re-sync local state when server filters change (e.g. sidebar navigation)
	$effect(() => {
		selectedStatuses = new Set(filters.status ? filters.status.split(',') : []);
		searchInput = filters.search;
		selectedPlatforms = new Set(filters.platform ? filters.platform.split(',') : []);
		selectedWorkLocations = new Set(filters.workLocation ? filters.workLocation.split(',') : []);
		selectedJobTypes = new Set(filters.jobType ? filters.jobType.split(',') : []);
		minScoreFilter = filters.minScore;
		datePostedFilter = filters.datePosted;
		sortFilter = filters.sort;
		payFilter = filters.pay;
		onSync();
	});

	// The view is the page's tabs (Top matches, All, Saved); everything else on
	// the page is a filter within it.
	const currentView = $derived(jobsViewOf(filters.status, filters.sort));
	/** Listing the jobs marked Not interested, which the view leaves out. */
	const showingMarked = $derived(filters.status === 'rejected');
	const profileId = $derived(data().selectedProfile!.id);

	$effect(() => {
		if (currentView) rememberJobsView(currentView);
	});

	const platformString = $derived([...selectedPlatforms].join(','));
	const workLocationString = $derived([...selectedWorkLocations].join(','));
	const jobTypeString = $derived([...selectedJobTypes].join(','));
	const statusString = $derived([...selectedStatuses].join(','));

	/*
	 * buildUrl() returns a bare query string ("?status=...") for the page already
	 * open: these are filter changes, not navigations to another route.
	 */
	function buildUrl(overrides: Record<string, string | undefined> = {}) {
		const params = new SvelteURLSearchParams();
		const st = overrides.status ?? statusString;
		const q = overrides.search ?? searchInput;
		const p = overrides.platform ?? platformString;
		const wl = overrides.workLocation ?? workLocationString;
		const jt = overrides.jobType ?? jobTypeString;
		const ms = overrides.minScore ?? minScoreFilter;
		const dp = overrides.datePosted ?? datePostedFilter;
		const srt = overrides.sort ?? sortFilter;
		const pay = overrides.pay ?? payFilter;
		const pg = overrides.page ?? '1';

		if (st) params.set('status', st);
		if (q) params.set('q', q);
		if (p) params.set('platform', p);
		if (wl) params.set('workLocation', wl);
		if (jt) params.set('jobType', jt);
		if (ms) params.set('minScore', ms);
		if (dp) params.set('datePosted', dp);
		if (srt) params.set('sort', srt);
		if (pay) params.set('pay', pay);
		if (pg !== '1') params.set('page', pg);

		return `?${params.toString()}`;
	}

	function applySearch() {
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(buildUrl({ page: '1' }));
	}

	/** For a filter someone picks: this view brings it back next time. */
	function applyFilter(overrides: Record<string, string | undefined>) {
		// Not from the marked jobs: a look back at those is no choice for the view.
		if (currentView && !showingMarked) rememberJobsFilters(currentView, overrides, profileId);
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(buildUrl({ ...overrides, page: '1' }));
	}

	function toggleSetValue(set: Set<string>, value: string): Set<string> {
		const next = new SvelteSet(set);
		if (next.has(value)) {
			next.delete(value);
		} else {
			next.add(value);
		}
		return next;
	}

	function togglePlatform(platformId: string) {
		selectedPlatforms = toggleSetValue(selectedPlatforms, platformId);
		applyFilter({ platform: [...selectedPlatforms].join(',') });
	}

	function toggleWorkLocation(value: string) {
		selectedWorkLocations = toggleSetValue(selectedWorkLocations, value);
		applyFilter({ workLocation: [...selectedWorkLocations].join(',') });
	}

	function toggleJobType(value: string) {
		selectedJobTypes = toggleSetValue(selectedJobTypes, value);
		applyFilter({ jobType: [...selectedJobTypes].join(',') });
	}

	function setMinScore(value: string) {
		minScoreFilter = value;
		// Picking an explicit threshold switches off the top-matches ranking.
		applyFilter({ minScore: value, sort: '' });
	}

	function setDatePosted(value: string) {
		datePostedFilter = value;
		applyFilter({ datePosted: value });
	}

	function setPay(value: string) {
		payFilter = value;
		applyFilter({ pay: value });
	}

	function toggleDropdown(name: string) {
		openDropdown = openDropdown === name ? null : name;
	}

	function handleWindowClick(e: MouseEvent) {
		if (!openDropdown) return;
		const target = e.target as HTMLElement;
		if (target.closest('[data-dropdown]')) return;
		openDropdown = null;
	}

	// Clears the filters within the view; the view itself is a tab, not a filter.
	function clearFilters() {
		searchInput = '';
		selectedPlatforms = new Set();
		selectedWorkLocations = new Set();
		selectedJobTypes = new Set();
		minScoreFilter = '';
		datePostedFilter = '';
		payFilter = '';
		applyFilter({
			search: '',
			platform: '',
			workLocation: '',
			jobType: '',
			minScore: '',
			datePosted: '',
			pay: ''
		});
	}

	// Check if any filters are active within the view
	const hasActiveFilters = $derived(
		filters.search ||
			filters.platform ||
			filters.workLocation ||
			filters.jobType ||
			filters.minScore ||
			filters.datePosted ||
			filters.pay
	);

	return {
		get searchInput() {
			return searchInput;
		},
		set searchInput(value) {
			searchInput = value;
		},
		get openDropdown() {
			return openDropdown;
		},
		set openDropdown(value) {
			openDropdown = value;
		},
		get selectedPlatforms() {
			return selectedPlatforms;
		},
		get selectedWorkLocations() {
			return selectedWorkLocations;
		},
		get selectedJobTypes() {
			return selectedJobTypes;
		},
		get minScoreFilter() {
			return minScoreFilter;
		},
		get datePostedFilter() {
			return datePostedFilter;
		},
		get sortFilter() {
			return sortFilter;
		},
		get payFilter() {
			return payFilter;
		},
		get currentView() {
			return currentView;
		},
		get showingMarked() {
			return showingMarked;
		},
		get hasActiveFilters() {
			return hasActiveFilters;
		},
		buildUrl,
		applySearch,
		togglePlatform,
		toggleWorkLocation,
		toggleJobType,
		setMinScore,
		setDatePosted,
		setPay,
		toggleDropdown,
		handleWindowClick,
		clearFilters
	};
}

export type JobFilters = ReturnType<typeof jobFilters>;
