<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { onLiveChange, watchLive, announceChange } from '#lib/components/live-updates.svelte.ts';
	import { SvelteSet } from 'svelte/reactivity';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowRight,
		faCheck,
		faHistory,
		faRotateLeft,
		faTrash,
		faXmark
	} from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../../profile/components/SectionHeader.svelte';
	import ConfirmModal from '../../profile/components/ConfirmModal.svelte';
	import ChangeDiff from '#lib/components/ChangeDiff.svelte';
	import DiffSegments from '#lib/components/DiffSegments.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import ImageLightbox from '#lib/components/media/ImageLightbox.svelte';
	import { timeAgo } from '#lib/format.ts';
	import {
		analyseChanges,
		asText,
		inlineDiff,
		isLong,
		shortSplit,
		shrinkage,
		summarizeValue,
		type AnalysedChange,
		type ChangeFact,
		type ChangePicture,
		type FieldChange,
		type OrderGroup
	} from '#lib/utils/change-analysis.ts';
	import type { SplitDiff } from '#lib/utils/word-diff.ts';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	/** Which surface made the change, in words rather than a column value. */
	const SOURCE_LABELS: Record<string, string> = {
		chat: 'the assistant',
		mcp: 'a connected app',
		ui: 'you'
	};

	/**
	 * The longest text a waiting request shows its diff for without a click,
	 * per side. A request is decided from its card, so a rewritten description
	 * is shown as the rewrite and not as "325 characters → 445 characters".
	 * Past this the word diff gets expensive to run for every card on load (see
	 * `analyseChanges`), and a text that long is a document, read on demand.
	 */
	const OPEN_DIFF_MAX_CHARS = 10_000;

	/** A long change shown whole on the card, rather than behind "View full text". */
	const opensInPlace = (change: FieldChange) =>
		!change.order &&
		!change.pictures &&
		!change.facts &&
		isLong(change) &&
		change.from.length <= OPEN_DIFF_MAX_CHARS &&
		change.to.length <= OPEN_DIFF_MAX_CHARS;

	/**
	 * The delete request being confirmed. Approving a delete takes two steps,
	 * because nothing puts the entry back: Delete on the card, then this
	 * confirmation, whose form is the only one that sends `confirm=delete`.
	 */
	let confirmingDelete = $state<{ id: number; label: string; with: string | null } | null>(null);
	let confirmForm: HTMLFormElement | undefined = $state();

	type Verb = 'approve' | 'reject' | 'revert';

	/**
	 * The submits still in flight, as `verb:id`. Applying a change can take a
	 * moment (a delete takes its children with it), and until the reload that
	 * follows lands the card looks exactly as it did before the click, so it
	 * reads as a button that did nothing and gets pressed again.
	 *
	 * Held until `update()` resolves, which is after the page data reloads: the
	 * spinner stays until the card has gone, not just until the server answered.
	 * The id comes from the form data rather than the card, because the delete
	 * confirmation submits a form that lives outside every card.
	 */
	const busy = new SvelteSet<string>();

	function track(verb: Verb): SubmitFunction {
		return ({ formData }) => {
			const key = `${verb}:${formData.get('id')}`;
			busy.add(key);
			return async ({ update }) => {
				try {
					await update();
					// Other tabs with this page or the bell open follow at once.
					void announceChange();
				} finally {
					busy.delete(key);
				}
			};
		};
	}

	const isBusy = (verb: Verb, id: number) => busy.has(`${verb}:${id}`);

	/*
	 * The feed is usually open beside the agent filing into it, so it follows
	 * new requests and decisions made elsewhere without a reload: it asks often
	 * while open, and reloads its data when the answer moves. The first answer
	 * only sets the mark, since the data was loaded with the page.
	 */
	watchLive();
	onLiveChange('changes', () => void invalidate('app:ai-changes'));

	type PendingRequest = PageData['pending'][number];

	const WAITING_BORDER = 'border-color: var(--dash-warning, var(--dash-border));';

	/**
	 * The waiting requests, gathered by the entry they are about. An agent often
	 * files several at once for one entry (three screenshots for a project, a
	 * rewrite and its picture), and as separate cards each one named the entry
	 * again and the list read three times longer than the decisions in it.
	 *
	 * Keyed by where the entry opens and what it is called, which together name
	 * one entry: two requests about one row get the same link and label, and a
	 * request whose target has no page falls back to its label alone. Groups keep
	 * the feed's order, newest first, by their newest request.
	 */
	const pendingGroups = $derived.by(() => {
		const groups: { key: string; requests: PendingRequest[] }[] = [];
		for (const request of data.pending) {
			const key = `${request.link ?? ''}\u0000${request.target.label}`;
			const group = groups.find((candidate) => candidate.key === key);
			if (group) group.requests.push(request);
			else groups.push({ key, requests: [request] });
		}
		return groups;
	});

	/**
	 * The change the last Apply made, for the notice that links to it. Its card
	 * moves from the waiting list to the history, which can be a long way down.
	 */
	const justApplied = $derived.by(() => {
		const approved = form && 'approved' in form ? form.approved : null;
		if (!approved) return null;
		return (
			data.entries.find((entry) => entry.fromRequest === approved && !entry.revertedAt) ?? null
		);
	});

	/** The picture a change card shows full size, while it is open. */
	let viewing = $state<ChangePicture | null>(null);

	function when(date: Date | string): string {
		return new Date(date).toLocaleString(undefined, {
			dateStyle: 'medium',
			timeStyle: 'short'
		});
	}
</script>

<svelte:head>
	<title>Recent Changes - Smart Job Seeker</title>
</svelte:head>

<!--
	What one change did, as its fields. Rendered for a pending request and for a
	history entry from the same definition: they are the same list of the same
	shape, and the two copies this replaced had already drifted from the chat's
	proposal card. See the `from` branch below for the drift that was visible.

	`open` is for a waiting request, which is decided from this card: a long text
	is shown as its diff in place instead of as two character counts and a
	"View full text" toggle, so nobody has to open the entry's page to see what
	Apply would write. The history keeps the toggle, since it is a log to scan.
-->
{#snippet changeList(changes: FieldChange[], open: boolean)}
	{@const inPlace = open ? changes.filter(opensInPlace) : []}
	{@const toggled = changes.filter((change) => !inPlace.includes(change))}
	<dl class="mt-4 space-y-4 text-sm">
		{#each changes as change (change.field)}
			<div>
				<dt class="mb-1 text-xs font-medium text-[var(--dash-text-secondary)]">
					{change.label}
					{#if shrinkage(change) > 0}
						<!--
							A replacement shorter than what it replaces is the one shape of edit
							whose loss is invisible: the new text reads perfectly well, and nothing
							about it says what used to be there.
						-->
						<span class="ml-1 font-normal text-amber-600 dark:text-amber-400">
							{shrinkage(change).toLocaleString()} characters shorter
						</span>
					{/if}
				</dt>
				<dd class="break-words">
					{#if change.pictures}
						<!-- Pictures are seen, not read: their names alone say little about which. -->
						{@render pictureRows(change.pictures)}
					{:else if change.order}
						<!-- A reorder adds and removes nothing, so it reads as its list. -->
						{@render orderList(change.order)}
					{:else if change.facts}
						{@render factList(change.facts)}
					{:else if inPlace.includes(change)}
						{@render textDiff(analyseChanges([change])[0])}
					{:else}
						{@const segments = inlineDiff(change)}
						{@const split = segments ? null : shortSplit(change)}
						<!--
							A small edit reads as a diff: the word that changed is marked, instead of
							left for the eye to find between two near-identical lines. A short rewrite
							reads as its two texts, one under the other, each marked with its half of
							the diff. A value being set or cleared, and anything long, fall back to
							old → new; the long ones get their full diff from ChangeDiff below.
						-->
						{#if segments}
							<DiffSegments {segments} />
						{:else if split}
							{@render shortRewrite(split)}
						{:else}
							<!--
								No arrow when nothing is being replaced. An add creates a row, so every
								`from` arrives as "—", and "empty → Smart Job Seeker" reads as a field
								that used to hold something and was cleared, on the row's own parent,
								where it reads as the project itself having been emptied. What the add
								is saying is just "Side project: Smart Job Seeker". Same branch as the
								chat's ProposalCard, which has had it since it started showing creates.
							-->
							{#if change.from !== '—'}
								<span class="line-through opacity-60">{summarizeValue(change.from)}</span>
								<span aria-hidden="true"> → </span>
							{/if}
							<span>{summarizeValue(change.to)}</span>
						{/if}
					{/if}
				</dd>
			</div>
		{/each}
	</dl>
	{#if toggled.length > 0}
		<div class="mt-2">
			<ChangeDiff changes={toggled} />
		</div>
	{/if}
{/snippet}

<!--
	A short rewrite, as the old text over the new one. The old one is not struck
	through: what it says is what the rewrite drops, so it has to be readable.
-->
{#snippet shortRewrite(split: SplitDiff)}
	<div class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 leading-relaxed">
		<span class="pt-0.5 text-xs text-[var(--dash-text-muted)]">Before</span>
		<span class="text-[var(--dash-text-secondary)]">
			<DiffSegments segments={split.before} strike={false} />
		</span>
		<span class="pt-0.5 text-xs text-[var(--dash-text-muted)]">After</span>
		<span><DiffSegments segments={split.after} /></span>
	</div>
{/snippet}

<!--
	A long text change, whole, in the form that reads: an edit as one text with
	what went and what arrived marked in it, a rewrite as the old and the new
	text side by side, and a text where there was none as itself. The same
	analysis as ChangeDiff's panel, laid out for a page that has the width.
-->
{#snippet textDiff({ change, segments, split }: AnalysedChange)}
	{@const box =
		'max-h-96 overflow-y-auto rounded-md border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 leading-relaxed whitespace-pre-wrap'}
	{#if split}
		<div class="grid gap-3 md:grid-cols-2">
			<div>
				<p class="mb-1 text-xs text-[var(--dash-text-muted)]">Before</p>
				<div class={box}><DiffSegments segments={split.before} strike={false} /></div>
			</div>
			<div>
				<p class="mb-1 text-xs text-[var(--dash-text-muted)]">After</p>
				<div class={box}>
					{#if split.after.length > 0}<DiffSegments segments={split.after} />{:else}<span
							class="text-[var(--dash-text-muted)]"
						>
							Empty
						</span>{/if}
				</div>
			</div>
		</div>
	{:else if segments}
		<div class={box}><DiffSegments {segments} /></div>
	{:else}
		<div class={box}>{asText(change.to) || 'Empty'}</div>
	{/if}
{/snippet}

<!--
	A reorder, as the list it will read as: the new order, one entry to a line,
	and the place each entry had wherever that is not the place it has now. Not
	a diff of the two orders, which can only show a move as a deletion in one
	place and an insertion in another. The old place is also what an agent's
	"moves the skill-match result up to third" is checked against.

	Every entry whose place changed is marked, including one that only shifted
	because others moved past it. Marking only a minimal set of moves would be
	quieter, but it would pick one of several equally short explanations, and
	not always the one the agent gave.
-->
<!--
	A change to a project's pictures, as the pictures, each small and opening
	full size on a click. A change that only puts one on or only takes one off
	shows just that one, outlined green or red: the rest stay as they are, and
	a row of them would only hide the one that moves. Anything else (a reorder,
	a logo replaced) shows what it had and what it will have, with what it adds
	outlined in green after and what it takes off in red before. The name stays
	under each, because it is the picture's description and the only thing that
	tells two similar screenshots apart.
-->
{#snippet pictureRows(pictures: { from: ChangePicture[]; to: ChangePicture[] })}
	{@const added = pictures.to.filter((picture) => picture.changed)}
	{@const removed = pictures.from.filter((picture) => picture.changed)}
	<div class="mt-1 space-y-2">
		{#if added.length === 1 && removed.length === 0}
			{@render pictureRow('Adds', added, 'to')}
		{:else if removed.length === 1 && added.length === 0}
			{@render pictureRow('Removes', removed, 'from')}
		{:else}
			{#if pictures.from.length > 0}
				{@render pictureRow('Before', pictures.from, 'from')}
			{/if}
			{@render pictureRow('After', pictures.to, 'to')}
		{/if}
	</div>
{/snippet}

{#snippet pictureRow(label: string, list: ChangePicture[], side: 'from' | 'to')}
	<div class="flex items-start gap-3">
		<span class="w-14 shrink-0 pt-1 text-xs text-[var(--dash-text-muted)]">{label}</span>
		{#if list.length === 0}
			<span class="text-[var(--dash-text-secondary)]">None</span>
		{:else}
			<ul class="flex flex-wrap gap-2">
				{#each list as picture, i (i)}
					<li class="w-28">
						<button
							type="button"
							class="relative block cursor-zoom-in"
							onclick={() => (viewing = picture)}
							aria-label="View {picture.name} full size"
							title={picture.name}
						>
							<img
								src={picture.thumb}
								alt={picture.name}
								loading="lazy"
								class="h-[4.5rem] w-28 rounded-md border-2 bg-[var(--dash-surface-hover)] object-contain {picture.changed
									? side === 'to'
										? 'border-[var(--dash-success)]'
										: 'border-[var(--dash-error)] opacity-60'
									: 'border-[var(--dash-border)]'}"
							/>
							{#if picture.cover}
								<span
									class="absolute top-1 left-1 rounded bg-[var(--dash-primary)] px-1 text-[10px] font-semibold text-white"
								>
									Cover
								</span>
							{/if}
						</button>
						<p
							class="mt-0.5 line-clamp-2 text-[11px] leading-tight text-[var(--dash-text-secondary)] {picture.changed &&
							side === 'from'
								? 'line-through'
								: ''}"
						>
							{picture.name}
						</p>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
{/snippet}

<!--
	A reorder's lists, one per group it moved. A single group is named on the
	card's own entry line (see `movedGroup` in +page.server.ts), so only several
	get a heading each, which is then the one thing telling the lists apart.
-->
{#snippet orderList(groups: OrderGroup[])}
	<div class="mt-1 space-y-3">
		{#each groups as group, g (g)}
			<div>
				{#if group.name && groups.length > 1}
					<p class="mb-0.5 font-medium">{group.name}</p>
				{/if}
				<ol>
					{#each group.entries as entry, i (entry.id)}
						<li class="flex gap-2">
							<span class="w-6 shrink-0 text-right text-[var(--dash-text-muted)] tabular-nums">
								{i + 1}.
							</span>
							<span class="min-w-0">
								{entry.name}
								{#if entry.was !== i + 1}
									<span class="ml-1 text-xs whitespace-nowrap text-[var(--dash-primary)]">
										<span aria-hidden="true">{entry.was > i + 1 ? '↑' : '↓'}</span> from {entry.was}
									</span>
								{/if}
							</span>
						</li>
					{/each}
				</ol>
			</div>
		{/each}
	</div>
{/snippet}

<!-- One of several things a change does (an import it starts), point by point. -->
{#snippet factList(facts: ChangeFact[])}
	<dl class="mt-1 grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
		{#each facts as fact, i (i)}
			<dt class="text-[var(--dash-text-muted)]">{fact.label}</dt>
			<dd class="min-w-0">{fact.value}</dd>
		{/each}
	</dl>
{/snippet}

<!--
	The top of a card: what the change does, and under it the entry it does it
	to. The title is the capability's, written for the chat, where "Correct this
	side project" sits on that project's page; here "this" is the line below it,
	so the entry is a line of its own and not one item in a row of details.

	The name of the thing is where you would click to go and look at it, so it
	is the link rather than a second one beside it. Absent for a change whose
	target has no page at all, which is why this branches instead of always
	linking. Shared by a request and a history entry, so a change goes to the
	same place before it is applied and after.

	The path is built on the server out of ids this profile owns, and never taken
	from the URL. Not `resolve()`: it is overloaded per literal route, so a route
	id in a variable satisfies no overload, and the paths here span several route
	trees.
-->
{#snippet cardHeading(title: string, label: string, link: string | null)}
	<h3 class="font-semibold">{title}</h3>
	<p class="mt-0.5 text-sm">
		{#if link}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
			<a class="group font-medium text-[var(--dash-primary)] hover:underline" href={link}>
				{label}
				<FontAwesomeIcon
					icon={faArrowRight}
					class="ml-0.5 h-3 w-3 transition-transform group-hover:translate-x-0.5"
				/>
			</a>
		{:else}
			<span class="font-medium">{label}</span>
		{/if}
	</p>
{/snippet}

<!--
	When, as it is mostly asked: how long ago. The date itself on hover.
-->
{#snippet stamp(date: Date | string)}
	<time datetime={new Date(date).toISOString()} title={when(date)}>{timeAgo(date)}</time>
{/snippet}

<!--
	One waiting request: what it does, why, what it changes, and Apply or
	Discard. `grouped` when it sits under a heading that already names its entry
	(see `pendingGroups`), so the entry is not named again on every item.
-->
{#snippet requestItem(request: PendingRequest, grouped: boolean)}
	{@const applying = isBusy('approve', request.id)}
	{@const discarding = isBusy('reject', request.id)}
	<!--
		The app revised its own request, so the drafts are gone from the list.
		Each draft's id is an anchor here: the link handed over for it still
		finds the version that is waiting.
	-->
	{#each request.replaces as draft (draft)}
		<span id="request-{draft}"></span>
	{/each}
	<div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
		<div class="min-w-0">
			{#if grouped}
				<h3 class="font-semibold">{request.title}</h3>
			{:else}
				{@render cardHeading(request.title, request.target.label, request.link)}
			{/if}
		</div>

		<div class="flex gap-2">
			{#if request.staleFields.length > 0 || request.refusal}
				<!-- Approval would be refused; see the note under the header. -->
			{:else if request.deletes}
				{@const deletes = request.deletes}
				<!-- Not a submit: the confirmation below sends the approval. -->
				<button
					type="button"
					class="flex items-center gap-2 rounded-md px-3 py-1.5 text-sm text-white disabled:cursor-wait disabled:opacity-70"
					style="background-color: var(--dash-error);"
					disabled={applying || discarding}
					aria-busy={applying}
					onclick={() =>
						(confirmingDelete = {
							id: request.id,
							label: request.target.label,
							with: deletes.with
						})}
				>
					{#if applying}
						<Spinner size="h-3.5 w-3.5" />
						Deleting…
					{:else}
						<FontAwesomeIcon icon={faTrash} class="h-3.5 w-3.5" />
						Delete
					{/if}
				</button>
			{:else}
				<form method="POST" action="?/approve" use:enhance={track('approve')}>
					<input type="hidden" name="id" value={request.id} />
					<button
						type="submit"
						class="flex items-center gap-2 rounded-md px-3 py-1.5 text-sm text-white disabled:cursor-wait disabled:opacity-70"
						style="background-color: var(--dash-primary);"
						disabled={applying || discarding}
						aria-busy={applying}
					>
						{#if applying}
							<Spinner size="h-3.5 w-3.5" />
							Applying…
						{:else}
							<FontAwesomeIcon icon={faCheck} class="h-3.5 w-3.5" />
							Apply
						{/if}
					</button>
				</form>
			{/if}
			<form method="POST" action="?/reject" use:enhance={track('reject')}>
				<input type="hidden" name="id" value={request.id} />
				<button
					type="submit"
					class="flex items-center gap-2 rounded-md border border-[var(--dash-border)] px-3 py-1.5 text-sm hover:bg-[var(--dash-surface-hover)] disabled:cursor-wait disabled:opacity-70"
					disabled={applying || discarding}
					aria-busy={discarding}
				>
					{#if discarding}
						<Spinner size="h-3.5 w-3.5" />
						Discarding…
					{:else}
						<FontAwesomeIcon icon={faXmark} class="h-3.5 w-3.5" />
						Discard
					{/if}
				</button>
			</form>
		</div>
	</div>

	{#if request.staleFields.length > 0}
		<p
			class="mt-3 rounded-md border p-2 text-sm"
			style="border-color: var(--dash-warning, var(--dash-border));"
		>
			This was asked for against an earlier version of
			{request.staleFields.join(', ').toLowerCase()}, which has changed since. Applying it would
			overwrite that change, so it can only be discarded. Ask for a new one if you still want it.
		</p>
	{:else if request.refusal}
		<!--
			Every other way approval would refuse it: the entry it was about is
			gone, or what it adds is there already. The reason is the refusal's own,
			the same words a press of Apply would have come back with.
		-->
		<div
			class="mt-3 rounded-md border p-2 text-sm"
			style="border-color: var(--dash-warning, var(--dash-border));"
		>
			<p>
				This can no longer be applied, so it can only be discarded. Ask for a new one if you still
				want it.
			</p>
			<p class="mt-1 text-[var(--dash-text-secondary)]">{request.refusal}</p>
		</div>
	{/if}

	{#if request.rationale}
		<!--
			The app's own account of why, as plain text. It was written outside
			this application by a model that may have been reading a document a
			stranger wrote, so it is never rendered as markup. Labelled, not
			quoted: in quotes and italics it read as something the applicant had
			said.
		-->
		<p class="mt-3 text-sm">
			<span class="font-medium text-[var(--dash-text-secondary)]">Why:</span>
			{request.rationale}
		</p>
	{/if}

	{#if request.approval && request.staleFields.length === 0 && !request.refusal}
		<p class="mt-3 text-sm">{request.approval}</p>
	{/if}

	{#if request.changes.length > 0}
		{@render changeList(request.changes, true)}
	{:else if request.whereInstead}
		<p class="mt-3 text-sm text-[var(--dash-text-secondary)]">
			This would take the entry off your CVs and exports. It stays on your
			{request.whereInstead} page, and you can put it back there.
		</p>
	{/if}

	<!--
		Who asked, when, and under which number: what an agent reports back
		(`request_id`), for matching this card to a chat. Needed for that and
		not for deciding, so it closes the card rather than heading it.
	-->
	<p class="mt-4 text-xs text-[var(--dash-text-muted)]">
		Asked by a connected app · {@render stamp(request.createdAt)} · Request {request.id}{#if request.replaces.length > 0}
			· revises {request.replaces.length > 1 ? 'requests' : 'request'}
			{request.replaces.join(', ')}{/if}
	</p>
{/snippet}

<div class="space-y-6">
	<SectionHeader title="Recent Changes" icon={faHistory} />

	<p class="text-[var(--dash-text-secondary)]">
		Every change made to your data — by you, by the assistant, or by a connected app — newest first,
		with what it replaced. Undo puts the old value back exactly as it was, which also means it
		overwrites anything changed since.
	</p>

	{#if form?.error}
		<p
			class="rounded-lg border p-3 text-sm whitespace-pre-line"
			style="background-color: var(--dash-error-light); border-color: var(--dash-error); color: var(--dash-error);"
		>
			{form.error}
		</p>
	{/if}

	{#if justApplied}
		<div
			role="status"
			class="rounded-lg border border-[var(--dash-success)] bg-[var(--dash-success-light)] p-3"
		>
			<p class="text-sm text-[var(--dash-success)]">
				<FontAwesomeIcon icon={faCheck} class="mr-1 h-3.5 w-3.5" />
				Applied
			</p>
			{@render cardHeading(justApplied.title, justApplied.target.label, justApplied.link)}
		</div>
	{/if}

	{#if data.pending.length > 0}
		<!--
			Waiting on a decision, above the history. A connected app asked for
			something it is not allowed to do on its own — overwriting text you
			wrote, taking an entry off your documents, or deleting one — and
			nothing happens until you say so here.
		-->
		<section class="space-y-4">
			<h2 class="text-lg font-semibold">Waiting for you</h2>
			<ul class="space-y-4">
				{#each pendingGroups as group (group.key)}
					{#if group.requests.length === 1}
						{@const request = group.requests[0]}
						<li id="request-{request.id}" class="rounded-lg border p-4" style={WAITING_BORDER}>
							{@render requestItem(request, false)}
						</li>
					{:else}
						{@const first = group.requests[0]}
						<!--
							Several requests about the same entry, under one heading that names it,
							so the entry is read once and its requests are decided side by side.
							Each keeps its own Apply and Discard: grouping is for reading, and
							every one of them is still a decision of its own.
						-->
						<li class="rounded-lg border p-4" style={WAITING_BORDER}>
							<p class="font-semibold">
								{#if first.link}
									<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
									<a class="group text-[var(--dash-primary)] hover:underline" href={first.link}>
										{first.target.label}
										<FontAwesomeIcon
											icon={faArrowRight}
											class="ml-0.5 h-3 w-3 transition-transform group-hover:translate-x-0.5"
										/>
									</a>
								{:else}
									{first.target.label}
								{/if}
							</p>
							<p class="text-xs text-[var(--dash-text-muted)]">
								{group.requests.length} changes waiting
							</p>
							<ul class="mt-2 divide-y divide-[var(--dash-border)]">
								{#each group.requests as request (request.id)}
									<li id="request-{request.id}" class="py-4 last:pb-0">
										{@render requestItem(request, true)}
									</li>
								{/each}
							</ul>
						</li>
					{/if}
				{/each}
			</ul>
		</section>

		<h2 class="text-lg font-semibold">History</h2>
	{/if}

	{#if data.entries.length === 0}
		<p class="rounded-lg border border-[var(--dash-border)] p-6 text-[var(--dash-text-secondary)]">
			Nothing yet. Every edit you make, and every change you accept from the assistant, is recorded
			here.
		</p>
	{:else}
		<ul class="space-y-4">
			{#each data.entries as entry (entry.id)}
				<!--
					Anchored like a pending request, so one of these can be linked to as
					well as named. The two ids are different things — a request is an
					unanswered proposal, a change is something that happened — which is
					why they are labelled rather than printed bare, and why they do not
					share a prefix.
				-->
				<li id="change-{entry.id}" class="rounded-lg border border-[var(--dash-border)] p-4">
					<div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
						<div class="min-w-0">
							{@render cardHeading(entry.title, entry.target.label, entry.link)}
						</div>

						{#if entry.revertedAt}
							<span class="text-sm text-[var(--dash-text-secondary)]">
								Undone {when(entry.revertedAt)}
							</span>
						{:else if entry.blockedBy}
							<!--
								Undoable, but not yet. A later change wrote the same fields of the
								same row, so this before-image is no longer the inverse of its own
								write — putting it back would discard the later change and leave a
								value nobody chose. Undo runs newest-first, which is the order this
								list is already in.
							-->
							<span class="text-sm text-[var(--dash-text-secondary)]">
								Undo “{entry.blockedBy}” above first
							</span>
						{:else if entry.revertible}
							{@const undoing = isBusy('revert', entry.id)}
							<form method="POST" action="?/revert" use:enhance={track('revert')}>
								<input type="hidden" name="id" value={entry.id} />
								<button
									type="submit"
									class="flex items-center gap-2 rounded-md border border-[var(--dash-border)] px-3 py-1.5 text-sm hover:bg-[var(--dash-surface-hover)] disabled:cursor-wait disabled:opacity-70"
									disabled={undoing}
									aria-busy={undoing}
								>
									{#if undoing}
										<Spinner size="h-3.5 w-3.5" />
										Undoing…
									{:else}
										<FontAwesomeIcon icon={faRotateLeft} class="h-3.5 w-3.5" />
										Undo
									{/if}
								</button>
							</form>
						{:else if entry.applicantNote}
							<!--
								The capability's own account of what it left behind, for the
								cases where naming a page is a poor description of it. A version
								add is the one that motivated this: it changes nothing anybody
								reads and leaves a version in a timeline awaiting a verdict,
								which "change it on your Interview Prep page" reads as a dead end
								rather than as the decision it is.

								Ahead of `whereInstead` rather than beside it, because the note
								names the page too and the two together say it twice.
							-->
							<span class="text-sm text-[var(--dash-text-secondary)]">
								{entry.applicantNote}
							</span>
						{:else if entry.whereInstead}
							<!--
								No undo for this one: the verb has no reverse through the
								registry, so the honest answer is where to do it by hand, the
								same shape as the assistant naming a page it cannot reach. A
								profile add reverses by removing the row it made and reaches the
								Undo branch above instead; what lands here is the verbs that
								cannot, and that have nothing more particular to say.

								Named rather than linked. `resolve()` is overloaded per literal
								route, so a route id held in a variable satisfies no overload, and
								the only way to link would be a second copy of the section-to-route
								table beside the declaration that exists to prevent exactly that.
								The section is one click away in the sidebar.
							-->
							<span class="text-sm text-[var(--dash-text-secondary)]">
								Change it on your {entry.whereInstead} page
							</span>
						{/if}
					</div>

					{#if entry.report}
						<p class="mt-3 text-sm whitespace-pre-line">{entry.report}</p>
					{/if}

					{#if entry.changes.length > 0}
						{@render changeList(entry.changes, false)}
					{/if}

					<p class="mt-4 text-xs text-[var(--dash-text-muted)]">
						Made by {entry.direct
							? 'the assistant, without asking'
							: (SOURCE_LABELS[entry.source] ?? entry.source)}
						· {@render stamp(entry.createdAt)}
						<!--
							What an agent calls this when it reports one back: `change_id` in the
							applied result, `request_id` in the tier 2 one. Shown so that "change
							1116" in a chat and a row on this page are visibly the same thing,
							which is the whole reason it is here.

							And the number it was approved under, where it was approved at all.
							The two run on separate sequences, so a change and a request whose
							numbers are close are not related: change 1110 really did come from
							request 110, and change 1111 came from no request at all. Printing
							only one of them is what made that pair unreadable.
						-->
						· Change {entry.id}{#if entry.fromRequest}, from Request {entry.fromRequest}{/if}
					</p>
				</li>
			{/each}
		</ul>
	{/if}
</div>

{#if viewing}
	<ImageLightbox
		src={viewing.full}
		alt={viewing.name}
		caption={viewing.name}
		onclose={() => (viewing = null)}
	/>
{/if}

<!-- The second step of approving a delete. Its id is set when the dialog opens. -->
<form
	method="POST"
	action="?/approve"
	use:enhance={track('approve')}
	bind:this={confirmForm}
	hidden
>
	<input type="hidden" name="id" value={confirmingDelete?.id ?? ''} />
	<input type="hidden" name="confirm" value="delete" />
</form>

<ConfirmModal
	isOpen={confirmingDelete !== null}
	title="Delete for good?"
	message={`Delete “${confirmingDelete?.label ?? ''}”${
		confirmingDelete?.with ? `, and with it ${confirmingDelete.with}` : ''
	}? This cannot be undone.`}
	confirmLabel="Delete"
	onCancel={() => (confirmingDelete = null)}
	onConfirm={() => {
		confirmForm?.requestSubmit();
		confirmingDelete = null;
	}}
/>
