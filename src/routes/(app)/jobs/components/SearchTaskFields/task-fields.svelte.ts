/**
 * The settings of an import task that save themselves: what each control is
 * on, and the field that saves it.
 *
 * Call it while a component sets up, and call `resync` from its `onMount`. It
 * owns the effects that feed the fields. `props` has to read the component's
 * props anew each time, so pass getters.
 */
import { untrack } from 'svelte';
import { autoSaveField } from '#lib/components/auto-save.svelte.ts';
import type { SearchTaskFieldsProps, SearchTaskFieldsRow } from './types';

export type TaskFields = ReturnType<typeof taskFields>;

// Parse helpers
function parseIntOrNull(val: unknown): number | null {
	if (val === undefined || val === null || val === '') return null;
	const n = typeof val === 'number' ? val : parseInt(String(val));
	return isNaN(n) || n < 1 ? null : n;
}

export function taskFields(props: {
	readonly searchTask: SearchTaskFieldsRow | null;
	readonly searchTaskId: number;
	readonly serverBrowserProvider: SearchTaskFieldsProps['serverBrowserProvider'];
}) {
	// ── Field state ──
	// Each editable field on the edit page is wrapped in an `autoSaveField`
	// helper: it owns the debounced PATCH, the in-flight state, and the undo
	// window. The UI just binds inputs and renders <AutoSaveIndicator>.
	//
	// For toggle+number combos (max_jobs, stop_after_duplicates, skip_first) the
	// UI still owns two bindable strings/bools; a $effect feeds the computed
	// value into the helper, which short-circuits when nothing actually changed.
	//
	// Every field starts from the task as it stood at mount (`task`) and owns its
	// value from then on: each saves itself, and its `onSaved` writes the result
	// back into the live `searchTask`. Another task gets a fresh copy of this
	// component (the page wraps it in `{#key data.searchTask.id}`), so no seed
	// here ever has to follow the prop.
	const task = untrack(() => props.searchTask);

	// Patch helpers — defined up here so the autoSaveField factories can
	// capture them without forward references.
	async function patchSearchTask(body: Record<string, unknown>) {
		const res = await fetch(`/api/import-tasks/${props.searchTaskId}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		});
		if (!res.ok) {
			const data = await res.json().catch(() => ({}));
			throw new Error(data.message || data.error || `Save failed (${res.status})`);
		}
	}

	// A feed platform's run has no browser, so the sign-in and browser sections
	// do not apply; it filters by country instead (planning/ATS-FEEDS.md).
	const isFeed = $derived(task?.job_platform?.fetch_mode === 'feed');

	// Search term — free text, debounced.
	let searchTermInput = $state<string>(task?.search_term ?? '');
	// Where (feed tasks): countries and "remote", free text, debounced.
	let searchLocationInput = $state<string>(task?.search_location ?? '');
	// Arm every field on the first real interaction with the form, so a browser
	// reload/autofill that repopulates a bound input does not trigger a save.
	function armFields() {
		for (const f of [
			searchTermField,
			searchLocationField,
			maxJobsField,
			skipExistingField,
			stopAfterDuplicatesField,
			skipFirstField,
			browserConfigField,
			keepMinimizedField,
			debugScreenshotsField,
			scheduleField
		]) {
			f.arm();
		}
	}

	const searchTermField = autoSaveField<string | null>({
		armOnInteraction: true,
		initial: task?.search_term ?? null,
		save: (v) => patchSearchTask({ search_term: v }),
		onSaved: (v) => {
			if (props.searchTask) props.searchTask.search_term = v;
			searchTermInput = v ?? '';
		},
		equal: (a, b) => (a ?? '') === (b ?? ''),
		debounceMs: 700
	});
	$effect(() => {
		const v = searchTermInput.trim() || null;
		searchTermField.set(v);
	});
	const searchLocationField = autoSaveField<string | null>({
		armOnInteraction: true,
		initial: task?.search_location ?? null,
		save: (v) => patchSearchTask({ search_location: v }),
		onSaved: (v) => {
			if (props.searchTask) props.searchTask.search_location = v;
			searchLocationInput = v ?? '';
		},
		equal: (a, b) => (a ?? '') === (b ?? ''),
		debounceMs: 700
	});
	$effect(() => {
		const v = searchLocationInput.trim() || null;
		searchLocationField.set(v);
	});

	let showAdvancedSearch = $state(false);

	// Max jobs — toggle + number.
	let maxJobsEnabled = $state<boolean>(task?.max_jobs != null);
	let maxJobsInput = $state<string>(task?.max_jobs?.toString() ?? '');
	const maxJobsField = autoSaveField<number | null>({
		armOnInteraction: true,
		initial: task?.max_jobs ?? null,
		save: (v) => patchSearchTask({ max_jobs: v }),
		onSaved: (v) => {
			if (props.searchTask) props.searchTask.max_jobs = v;
			maxJobsEnabled = v != null;
			maxJobsInput = v?.toString() ?? '';
		},
		debounceMs: 400
	});
	$effect(() => {
		maxJobsField.set(maxJobsEnabled ? parseIntOrNull(maxJobsInput) : null);
	});

	// Skip existing — boolean toggle.
	let skipExisting = $state<boolean>(task?.skip_existing ?? false);
	const skipExistingField = autoSaveField<boolean>({
		armOnInteraction: true,
		initial: task?.skip_existing ?? false,
		save: (v) => patchSearchTask({ skip_existing: v }),
		onSaved: (v) => {
			if (props.searchTask) props.searchTask.skip_existing = v;
			skipExisting = v;
		}
	});
	$effect(() => {
		skipExistingField.set(skipExisting);
	});

	// Stop after N duplicates — toggle + number.
	let stopAfterDuplicatesEnabled = $state<boolean>(task?.stop_after_duplicates != null);
	let stopAfterDuplicatesInput = $state<string>(task?.stop_after_duplicates?.toString() ?? '');
	const stopAfterDuplicatesField = autoSaveField<number | null>({
		armOnInteraction: true,
		initial: task?.stop_after_duplicates ?? null,
		save: (v) => patchSearchTask({ stop_after_duplicates: v }),
		onSaved: (v) => {
			if (props.searchTask) props.searchTask.stop_after_duplicates = v;
			stopAfterDuplicatesEnabled = v != null;
			stopAfterDuplicatesInput = v?.toString() ?? '';
		},
		debounceMs: 400
	});
	$effect(() => {
		stopAfterDuplicatesField.set(
			stopAfterDuplicatesEnabled ? parseIntOrNull(stopAfterDuplicatesInput) : null
		);
	});

	// Skip first N — toggle + number.
	let skipFirstEnabled = $state<boolean>(task?.skip_first != null);
	let skipFirstInput = $state<string>(task?.skip_first?.toString() ?? '');
	const skipFirstField = autoSaveField<number | null>({
		armOnInteraction: true,
		initial: task?.skip_first ?? null,
		save: (v) => patchSearchTask({ skip_first: v }),
		onSaved: (v) => {
			if (props.searchTask) props.searchTask.skip_first = v;
			skipFirstEnabled = v != null;
			skipFirstInput = v?.toString() ?? '';
		},
		debounceMs: 400
	});
	$effect(() => {
		skipFirstField.set(skipFirstEnabled ? parseIntOrNull(skipFirstInput) : null);
	});

	// Browser provider + tunnel device — saved as one PATCH since switching
	// provider can cascade a device pick, and we want a single Saved · Undo
	// pill rather than two racing indicators.
	type BrowserConfig = {
		provider: string | null;
		apiKey: number | null;
	};
	let browserProvider = $state<string | null>(task?.browser_provider ?? null);
	let sjsBrowserApiKey = $state<number | null>(task?.sjsbrowser_api_key ?? null);
	const browserConfigField = autoSaveField<BrowserConfig>({
		armOnInteraction: true,
		initial: {
			provider: task?.browser_provider ?? null,
			apiKey: task?.sjsbrowser_api_key ?? null
		},
		save: (v) =>
			patchSearchTask({
				browser_provider: v.provider,
				sjsbrowser_api_key: v.apiKey
			}),
		onSaved: (v) => {
			if (props.searchTask) {
				props.searchTask.browser_provider = v.provider;
				props.searchTask.sjsbrowser_api_key = v.apiKey;
			}
			browserProvider = v.provider;
			sjsBrowserApiKey = v.apiKey;
		},
		equal: (a, b) => a.provider === b.provider && a.apiKey === b.apiKey
	});
	$effect(() => {
		browserConfigField.set({
			provider: browserProvider,
			apiKey: sjsBrowserApiKey
		});
	});

	// Keep minimized — boolean toggle.
	let keepMinimized = $state<boolean>(task?.keep_minimized ?? true);
	const keepMinimizedField = autoSaveField<boolean>({
		armOnInteraction: true,
		initial: task?.keep_minimized ?? true,
		save: (v) => patchSearchTask({ keep_minimized: v }),
		onSaved: (v) => {
			if (props.searchTask) props.searchTask.keep_minimized = v;
			keepMinimized = v;
		}
	});
	$effect(() => {
		keepMinimizedField.set(keepMinimized);
	});

	// Debug screenshots — boolean toggle (staff-only). PATCH endpoint also
	// enforces the staff gate server-side, so a non-staff user with a hand-
	// crafted request still can't enable this.
	let debugScreenshots = $state<boolean>(Boolean(task?.debug_screenshots));
	const debugScreenshotsField = autoSaveField<boolean>({
		armOnInteraction: true,
		initial: Boolean(task?.debug_screenshots),
		save: (v) => patchSearchTask({ debug_screenshots: v }),
		onSaved: (v) => {
			if (props.searchTask) props.searchTask.debug_screenshots = v;
			debugScreenshots = v;
		}
	});
	$effect(() => {
		debugScreenshotsField.set(debugScreenshots);
	});

	// Schedule — enabled + interval + preferred hour, all in one PATCH.
	type ScheduleConfig = {
		intervalHours: number | null;
		preferredHour: number;
	};
	let scheduleEnabled = $state<boolean>(task?.schedule_interval_hours != null);
	let scheduleIntervalInput = $state<string>(task?.schedule_interval_hours?.toString() ?? '24');
	let schedulePreferredHour = $state<number>(task?.schedule_preferred_hour ?? 9);
	const scheduleField = autoSaveField<ScheduleConfig>({
		armOnInteraction: true,
		initial: {
			intervalHours: task?.schedule_interval_hours ?? null,
			preferredHour: task?.schedule_preferred_hour ?? 9
		},
		save: (v) =>
			patchSearchTask({
				schedule_interval_hours: v.intervalHours,
				schedule_preferred_hour: v.preferredHour
			}),
		onSaved: (v) => {
			if (props.searchTask) {
				props.searchTask.schedule_interval_hours = v.intervalHours;
				props.searchTask.schedule_preferred_hour = v.preferredHour;
			}
			scheduleEnabled = v.intervalHours != null;
			scheduleIntervalInput = (v.intervalHours ?? 24).toString();
			schedulePreferredHour = v.preferredHour;
		},
		equal: (a, b) => a.intervalHours === b.intervalHours && a.preferredHour === b.preferredHour
	});
	$effect(() => {
		scheduleField.set({
			intervalHours: scheduleEnabled ? parseInt(scheduleIntervalInput) : null,
			preferredHour: schedulePreferredHour
		});
	});

	// Computed: tunnel mode for conditional sections. Tracks the *saved*
	// provider (what's actually live) rather than the in-flight pick.
	const effectiveBrowserProvider = $derived(browserConfigField.saved.provider);
	const isTunnelMode = $derived(
		effectiveBrowserProvider === 'tunnel' ||
			(!effectiveBrowserProvider && props.serverBrowserProvider === 'tunnel')
	);

	function resync() {
		if (props.searchTask) {
			searchTermInput = props.searchTask.search_term ?? '';
			searchLocationInput = props.searchTask.search_location ?? '';
			maxJobsEnabled = props.searchTask.max_jobs != null;
			maxJobsInput = props.searchTask.max_jobs?.toString() ?? '';
			skipFirstEnabled = props.searchTask.skip_first != null;
			skipFirstInput = props.searchTask.skip_first?.toString() ?? '';
			stopAfterDuplicatesEnabled = props.searchTask.stop_after_duplicates != null;
			stopAfterDuplicatesInput = props.searchTask.stop_after_duplicates?.toString() ?? '';
			skipExisting = props.searchTask.skip_existing ?? false;
			browserProvider = props.searchTask.browser_provider ?? null;
			sjsBrowserApiKey = props.searchTask.sjsbrowser_api_key ?? null;
			keepMinimized = props.searchTask.keep_minimized ?? true;
			debugScreenshots = Boolean(props.searchTask.debug_screenshots);
			scheduleEnabled = props.searchTask.schedule_interval_hours != null;
			scheduleIntervalInput = props.searchTask.schedule_interval_hours?.toString() ?? '24';
			schedulePreferredHour = props.searchTask.schedule_preferred_hour ?? 9;

			searchTermField.reset(props.searchTask.search_term ?? null);
			searchLocationField.reset(props.searchTask.search_location ?? null);
			maxJobsField.reset(props.searchTask.max_jobs ?? null);
			skipExistingField.reset(props.searchTask.skip_existing ?? false);
			stopAfterDuplicatesField.reset(props.searchTask.stop_after_duplicates ?? null);
			skipFirstField.reset(props.searchTask.skip_first ?? null);
			browserConfigField.reset({
				provider: props.searchTask.browser_provider ?? null,
				apiKey: props.searchTask.sjsbrowser_api_key ?? null
			});
			keepMinimizedField.reset(props.searchTask.keep_minimized ?? true);
			debugScreenshotsField.reset(Boolean(props.searchTask.debug_screenshots));
			scheduleField.reset({
				intervalHours: props.searchTask.schedule_interval_hours ?? null,
				preferredHour: props.searchTask.schedule_preferred_hour ?? 9
			});
		}
	}

	return {
		get isFeed() {
			return isFeed;
		},
		get isTunnelMode() {
			return isTunnelMode;
		},
		get searchTermInput() {
			return searchTermInput;
		},
		set searchTermInput(value: string) {
			searchTermInput = value;
		},
		get searchLocationInput() {
			return searchLocationInput;
		},
		set searchLocationInput(value: string) {
			searchLocationInput = value;
		},
		get showAdvancedSearch() {
			return showAdvancedSearch;
		},
		set showAdvancedSearch(value: boolean) {
			showAdvancedSearch = value;
		},
		get maxJobsEnabled() {
			return maxJobsEnabled;
		},
		set maxJobsEnabled(value: boolean) {
			maxJobsEnabled = value;
		},
		get maxJobsInput() {
			return maxJobsInput;
		},
		set maxJobsInput(value: string) {
			maxJobsInput = value;
		},
		get skipExisting() {
			return skipExisting;
		},
		set skipExisting(value: boolean) {
			skipExisting = value;
		},
		get stopAfterDuplicatesEnabled() {
			return stopAfterDuplicatesEnabled;
		},
		set stopAfterDuplicatesEnabled(value: boolean) {
			stopAfterDuplicatesEnabled = value;
		},
		get stopAfterDuplicatesInput() {
			return stopAfterDuplicatesInput;
		},
		set stopAfterDuplicatesInput(value: string) {
			stopAfterDuplicatesInput = value;
		},
		get skipFirstEnabled() {
			return skipFirstEnabled;
		},
		set skipFirstEnabled(value: boolean) {
			skipFirstEnabled = value;
		},
		get skipFirstInput() {
			return skipFirstInput;
		},
		set skipFirstInput(value: string) {
			skipFirstInput = value;
		},
		get browserProvider() {
			return browserProvider;
		},
		set browserProvider(value: string | null) {
			browserProvider = value;
		},
		get sjsBrowserApiKey() {
			return sjsBrowserApiKey;
		},
		set sjsBrowserApiKey(value: number | null) {
			sjsBrowserApiKey = value;
		},
		get keepMinimized() {
			return keepMinimized;
		},
		set keepMinimized(value: boolean) {
			keepMinimized = value;
		},
		get debugScreenshots() {
			return debugScreenshots;
		},
		set debugScreenshots(value: boolean) {
			debugScreenshots = value;
		},
		get scheduleEnabled() {
			return scheduleEnabled;
		},
		set scheduleEnabled(value: boolean) {
			scheduleEnabled = value;
		},
		get scheduleIntervalInput() {
			return scheduleIntervalInput;
		},
		set scheduleIntervalInput(value: string) {
			scheduleIntervalInput = value;
		},
		get schedulePreferredHour() {
			return schedulePreferredHour;
		},
		set schedulePreferredHour(value: number) {
			schedulePreferredHour = value;
		},
		searchTermField,
		searchLocationField,
		maxJobsField,
		skipExistingField,
		stopAfterDuplicatesField,
		skipFirstField,
		browserConfigField,
		keepMinimizedField,
		debugScreenshotsField,
		scheduleField,
		patchSearchTask,
		armFields,
		resync
	};
}
