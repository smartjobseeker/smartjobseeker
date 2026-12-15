<script lang="ts">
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
	}

	let {
		idPrefix,
		url = $bindable(),
		repoUrl = $bindable(),
		startDate = $bindable(),
		endDate = $bindable(),
		onblur
	}: Props = $props();

	const inputClass =
		'w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none';
	const labelClass = 'mb-1 block text-sm font-medium text-[var(--dash-text)]';
</script>

<div>
	<label for="{idPrefix}-url" class={labelClass}>Website URL</label>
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
<div>
	<label for="{idPrefix}-repo" class={labelClass}>Repo URL</label>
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
	<label for="{idPrefix}-start" class={labelClass}>Start Date</label>
	<input id="{idPrefix}-start" type="date" bind:value={startDate} {onblur} class={inputClass} />
</div>
<div>
	<label for="{idPrefix}-end" class={labelClass}>End Date</label>
	<input id="{idPrefix}-end" type="date" bind:value={endDate} {onblur} class={inputClass} />
</div>
