<script lang="ts">
	/*
	 * A spreadsheet of jobs, before its rows become postings: which column is
	 * which. The roles start as `guessColumnRoles` guesses them from the
	 * headers and values, and the user corrects them here. A column mapped to
	 * a field pins that field for every row; the rest go into each posting's
	 * text for extraction to read (`$lib/job-table.ts`). Nothing is read by a
	 * model until the list after this.
	 */
	import { untrack } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowLeft,
		faArrowRight,
		faChevronDown,
		faChevronRight,
		faExclamationTriangle
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import type { FoundPostings, FoundTable } from '#lib/found-postings.ts';
	import {
		COLUMN_ROLES,
		guessColumnRoles,
		mappingProblem,
		postingsFromTable,
		type ColumnRole
	} from '#lib/job-table.ts';

	interface Props {
		table: FoundTable;
		onBack: () => void;
		onDone: (found: FoundPostings) => void;
	}

	let { table, onBack, onDone }: Props = $props();

	// Guessed once: the page mounts a new mapping for every file, and the
	// roles are the user's to change from then on.
	let roles = $state<ColumnRole[]>(untrack(() => guessColumnRoles(table.columns, table.rows)));
	let showPreview = $state(false);

	let problem = $derived(mappingProblem(roles));
	let postings = $derived(problem ? [] : postingsFromTable(table, roles));

	/** One column per field: picking a field for a column frees the column that had it. */
	function setRole(index: number, role: ColumnRole) {
		const single = !['text', 'skip'].includes(role);
		roles = roles.map((r, i) => (i === index ? role : single && r === role ? 'text' : r));
	}

	function example(index: number): string {
		const value = table.rows.find((r) => (r[index] ?? '').trim())?.[index] ?? '';
		const flat = value.replace(/\s+/g, ' ').trim();
		return flat.length > 90 ? `${flat.slice(0, 90)}…` : flat;
	}

	const selectClass =
		'w-full px-2 py-1.5 text-sm bg-[var(--dash-bg)] border border-[var(--dash-border)] rounded-md text-[var(--dash-text)] focus:outline-none focus:ring-2 focus:ring-[var(--dash-primary)]';
</script>

<div class="max-w-3xl space-y-6 pb-8">
	<div>
		<button
			type="button"
			onclick={onBack}
			class="mb-2 inline-flex items-center gap-1.5 text-xs text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-3 w-3" />
			Back to paste
		</button>
		<h1 class="text-xl font-semibold text-[var(--dash-text)]">Which column is which?</h1>
		<p class="mt-1 text-sm text-[var(--dash-text-muted)]">
			We read {table.rows.length}
			{table.rows.length === 1 ? 'row' : 'rows'}{table.sheet
				? ` from the sheet "${table.sheet}"`
				: ''}. Check what each column holds. A column you mark as a field is taken as it is; the
			others are read along with the description, for the pay, the hours and the skills.
		</p>
	</div>

	{#if table.dropped > 0}
		<div
			class="flex items-start gap-2 rounded-lg border border-yellow-500/40 bg-[var(--dash-warning-bg,rgba(234,179,8,0.12))] px-3 py-2.5"
		>
			<FontAwesomeIcon
				icon={faExclamationTriangle}
				class="mt-0.5 h-4 w-4 flex-shrink-0 text-yellow-500"
			/>
			<p class="text-sm text-[var(--dash-text-secondary)]">
				The sheet had {table.dropped} more rows after these, which were left out. Split it into smaller
				files to add those.
			</p>
		</div>
	{/if}

	<Card padding="none">
		<div class="divide-y divide-[var(--dash-border)]">
			{#each table.columns as column, i (i)}
				<div class="grid grid-cols-1 items-center gap-2 px-4 py-3 sm:grid-cols-[1fr_12rem]">
					<div class="min-w-0">
						<p class="text-sm font-medium text-[var(--dash-text)]">
							{column || `Column ${i + 1}`}
						</p>
						<p class="truncate text-xs text-[var(--dash-text-muted)]">
							{example(i) || 'Empty'}
						</p>
					</div>
					<select
						aria-label="What column {column || i + 1} holds"
						value={roles[i]}
						onchange={(e) => setRole(i, e.currentTarget.value as ColumnRole)}
						class={selectClass}
					>
						{#each COLUMN_ROLES as option (option.role)}
							<option value={option.role}>{option.label}</option>
						{/each}
					</select>
				</div>
			{/each}
		</div>
	</Card>

	{#if postings.length > 0}
		<div>
			<button
				type="button"
				onclick={() => (showPreview = !showPreview)}
				class="flex items-center gap-1 text-xs text-[var(--dash-text-muted)] hover:text-[var(--dash-text)]"
			>
				<FontAwesomeIcon icon={showPreview ? faChevronDown : faChevronRight} class="h-2.5 w-2.5" />
				{showPreview ? 'Hide' : 'Show'} the first posting as it will be read
			</button>
			{#if showPreview}
				<pre
					class="mt-2 max-h-72 overflow-auto rounded-md border border-[var(--dash-border)] bg-[var(--dash-bg)] p-2 font-sans text-xs whitespace-pre-wrap text-[var(--dash-text-secondary)]">{postings[0]
						.text}</pre>
			{/if}
		</div>
	{/if}

	<div class="flex items-center justify-between gap-3">
		<p class="text-sm {problem ? 'text-[var(--dash-error)]' : 'text-[var(--dash-text-muted)]'}">
			{#if problem}
				{problem}
			{:else if postings.length === 0}
				No row has a title or a description in the columns marked.
			{:else}
				{postings.length} {postings.length === 1 ? 'row' : 'rows'} with a job in them.
			{/if}
		</p>
		<button
			type="button"
			onclick={() => onDone({ postings, dropped: 0, source: 'table' })}
			disabled={postings.length === 0}
			class="flex items-center gap-2 rounded-md bg-[var(--dash-primary)] px-4 py-2 text-sm text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:opacity-60"
		>
			Continue
			<FontAwesomeIcon icon={faArrowRight} class="h-3.5 w-3.5" />
		</button>
	</div>
</div>
