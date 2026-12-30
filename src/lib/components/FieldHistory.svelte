<!--
	The older versions of one text field, and a way back to each.

	A clock beside the field's label, there only when it has an older version. It
	shows when the field is hovered or focused, and always on a touch screen: put
	it inside an element with the class `group/field`.

	Restoring first has the server keep the text the field holds, so that one joins
	this list whatever its age. Then `onrestore` puts the old text in the field as
	if it were typed, and the field's own save does the rest.

	In a form with a Save button, pass `staged`: restoring only fills the field,
	and Save or Cancel decides, as for anything typed there.

	After a save, the page says so with `fieldHistory.saved(entity, id)`, which is
	what makes the clock appear on a field's first change.
-->
<script lang="ts">
	import { faClockRotateLeft } from '@fortawesome/free-solid-svg-icons';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { clickOutside } from '#lib/actions/popover.ts';
	import { timeAgo } from '#lib/format.ts';
	import { fieldHistory, type FieldVersion } from '#lib/stores/field-history.svelte.ts';

	interface Props {
		/** A profile section, or `profile` for the profile's own fields. */
		entity: string;
		id: number;
		field: string;
		/** The field's name on the page. */
		label?: string;
		/** The field is saved by a button and not as you type. */
		staged?: boolean;
		onrestore: (value: string) => void;
	}

	let { entity, id, field, label = 'this field', staged = false, onrestore }: Props = $props();

	$effect(() => {
		if (id > 0) void fieldHistory.load(entity, id);
	});

	/** Said only when it was not the user, who knows their own edits. */
	const REPLACED_BY = {
		ui: '',
		chat: ' · replaced by the assistant',
		mcp: ' · replaced by a connected app'
	};

	let open = $state(false);
	let versions = $state<FieldVersion[] | null>(null);
	let error = $state('');
	/** Which one shows its whole text, by position. */
	let expanded = $state<number | null>(null);

	async function toggle() {
		open = !open;
		if (!open) return;
		versions = null;
		error = '';
		expanded = null;
		try {
			versions = await fieldHistory.versions(entity, id, field);
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not load the older versions.';
		}
	}

	/**
	 * It opens to the left of the clock, where a field near the edge has no room.
	 * The page's `main` runs on under the sidebar, with padding to keep clear of it.
	 */
	function keepOnPage(node: HTMLElement) {
		if (getComputedStyle(node).position !== 'absolute') return;
		const main = node.closest('main');
		const edge = main
			? main.getBoundingClientRect().left + parseFloat(getComputedStyle(main).paddingLeft)
			: 8;
		const over = edge - node.getBoundingClientRect().left;
		if (over > 0) node.style.transform = `translateX(${over}px)`;
	}

	async function restore(version: FieldVersion) {
		error = '';
		try {
			if (!staged) await fieldHistory.keepBeforeRestore(entity, id, field, version.value);
			onrestore(version.value);
			open = false;
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not restore this version.';
		}
	}

	async function clear() {
		if (
			!confirm(
				`Delete all older versions of ${label}? You can't get them back. The current text stays.`
			)
		) {
			return;
		}
		error = '';
		try {
			await fieldHistory.clear(entity, id, field);
			open = false;
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not clear the history.';
		}
	}
</script>

<!-- In the capture phase, so Escape closes this list and not the popup it is in. -->
<svelte:window
	onkeydowncapture={(e) => {
		if (!open || e.key !== 'Escape') return;
		e.stopPropagation();
		open = false;
	}}
/>

{#if open || fieldHistory.has(entity, id, field)}
	<div class="relative inline-flex shrink-0" use:clickOutside={() => (open = false)}>
		<button
			type="button"
			onclick={toggle}
			aria-label={`Older versions of ${label}`}
			aria-expanded={open}
			title="Older versions"
			class="-my-1 flex rounded p-1 transition hover:text-[var(--dash-primary)] focus-visible:opacity-100 [@media(hover:none)]:opacity-100
				{open
				? 'text-[var(--dash-primary)]'
				: 'text-[var(--dash-text-muted)] opacity-0 group-focus-within/field:opacity-100 group-hover/field:opacity-100'}"
		>
			<FontAwesomeIcon icon={faClockRotateLeft} class="h-3 w-3" />
		</button>

		{#if open}
			<div
				{@attach keepOnPage}
				class="fixed inset-x-2 bottom-2 z-50 rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] p-3 shadow-lg sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:bottom-auto sm:z-30 sm:mt-1 sm:w-88"
				role="dialog"
				aria-label={`Older versions of ${label}`}
			>
				<div class="mb-2 flex items-center justify-between gap-3">
					<p class="text-xs font-semibold text-[var(--dash-text-secondary)]">Older versions</p>
					{#if versions?.length}
						<button
							type="button"
							onclick={clear}
							class="text-[11px] text-[var(--dash-text-muted)] hover:text-[var(--dash-error)]"
						>
							Clear history
						</button>
					{/if}
				</div>
				{#if error}
					<p role="alert" class="text-xs text-[var(--dash-error)]">{error}</p>
				{/if}
				{#if versions === null}
					{#if !error}<p class="text-xs text-[var(--dash-text-muted)]">Loading…</p>{/if}
				{:else if versions.length === 0}
					<p class="text-xs text-[var(--dash-text-muted)]">There are none.</p>
				{:else}
					<ul class="max-h-80 divide-y divide-[var(--dash-border)] overflow-y-auto">
						{#each versions as version, i (version.replacedAt + version.value)}
							<li class="py-2 first:pt-0 last:pb-0">
								<div class="flex items-baseline justify-between gap-3 text-[11px]">
									<span class="text-[var(--dash-text-muted)]">
										<time
											datetime={version.replacedAt}
											title={new Date(version.replacedAt).toLocaleString()}
										>
											{timeAgo(version.replacedAt)}
										</time>{REPLACED_BY[version.replacedBy]}
									</span>
									<button
										type="button"
										onclick={() => restore(version)}
										class="shrink-0 font-medium text-[var(--dash-primary)] hover:underline"
									>
										Restore
									</button>
								</div>
								<button
									type="button"
									onclick={() => (expanded = expanded === i ? null : i)}
									aria-expanded={expanded === i}
									class="mt-0.5 w-full text-left text-xs break-words whitespace-pre-wrap text-[var(--dash-text)]
										{expanded === i ? '' : 'line-clamp-3'}"
								>
									{version.value}
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		{/if}
	</div>
{/if}
