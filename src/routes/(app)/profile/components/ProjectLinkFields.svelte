<script lang="ts">
	import FieldHistory from '#lib/components/FieldHistory.svelte';

	/**
	 * A project's two links and its dates, for both project editors.
	 *
	 * The website is where the project can be seen; the repo is where its code
	 * lives. They were one "URL" field on one page and two on the other until
	 * the labels drifted apart (planning/ROLE-PROJECT-PARITY.md), which is why
	 * the fields both pages share are written once, here.
	 *
	 * Rendered as four cells of the caller's grid, so each page keeps its own
	 * layout around them.
	 *
	 * Every input is `autocomplete="off"`, and that matters most for the dates.
	 * On a history entry the browser loads afresh, it puts back the values the
	 * inputs held when the entry was left. `bind:value` takes those over at
	 * hydration, and both editors save as you type. When the entry had been
	 * showing another project's form, that put the other project's dates in
	 * this one. `autocomplete="off"` tells the browser not to restore a field.
	 */
	interface Props {
		/** Prefix for the inputs' ids, unique on the page. */
		idPrefix: string;
		url: string;
		repoUrl: string;
		/** `YYYY-MM-DD`, as `<input type="date">` reads and writes. */
		startDate: string;
		endDate: string;
		/** A field was left: for a page that saves on blur. */
		onblur?: () => void;
		/** The project, for the links' older versions. Dates have none. */
		history?: { entity: string; id: number };
	}

	let {
		idPrefix,
		url = $bindable(),
		repoUrl = $bindable(),
		startDate = $bindable(),
		endDate = $bindable(),
		onblur,
		history
	}: Props = $props();

	const inputClass =
		'w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none';
	const labelClass = 'block text-sm font-medium text-[var(--dash-text)]';
</script>

<div class="group/field">
	<div class="mb-1 flex items-center justify-between gap-2">
		<label for="{idPrefix}-url" class={labelClass}>Website URL</label>
		{#if history}
			<FieldHistory {...history} field="url" label="Website URL" onrestore={(v) => (url = v)} />
		{/if}
	</div>
	<input
		id="{idPrefix}-url"
		type="url"
		autocomplete="off"
		bind:value={url}
		{onblur}
		placeholder="https://example.com"
		class={inputClass}
	/>
</div>
<div class="group/field">
	<div class="mb-1 flex items-center justify-between gap-2">
		<label for="{idPrefix}-repo" class={labelClass}>Repo URL</label>
		{#if history}
			<FieldHistory
				{...history}
				field="repo_url"
				label="Repo URL"
				onrestore={(v) => (repoUrl = v)}
			/>
		{/if}
	</div>
	<input
		id="{idPrefix}-repo"
		type="url"
		autocomplete="off"
		bind:value={repoUrl}
		{onblur}
		placeholder="https://github.com/you/project"
		class={inputClass}
	/>
</div>
<div>
	<label for="{idPrefix}-start" class="mb-1 {labelClass}">Start date</label>
	<input
		id="{idPrefix}-start"
		type="date"
		autocomplete="off"
		bind:value={startDate}
		{onblur}
		class={inputClass}
	/>
</div>
<div>
	<label for="{idPrefix}-end" class="mb-1 {labelClass}">End date</label>
	<input
		id="{idPrefix}-end"
		type="date"
		autocomplete="off"
		bind:value={endDate}
		{onblur}
		class={inputClass}
	/>
</div>
