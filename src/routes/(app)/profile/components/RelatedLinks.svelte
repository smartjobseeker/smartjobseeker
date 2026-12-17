<script lang="ts">
	/**
	 * Pages related to a role or project that are not its own site: the agency
	 * that built the front end, the product it ran on, an article about it.
	 *
	 * The entry's own website prints; these never do. They are for the applicant
	 * before an interview and for the story writer, which reads the note beside
	 * each one. Saved one link at a time through `/api/related-links`, outside the
	 * entry's own auto-save, because they are rows of their own
	 * (`related_links` in schema.ts says why).
	 *
	 * The order is the applicant's: a drag by the grip saves at once, the way
	 * a project's screenshots do.
	 */
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { flip } from 'svelte/animate';
	import { dragHandle, dragHandleZone } from 'svelte-dnd-action';
	import { faGripVertical, faPen, faPlus, faTrash } from '@fortawesome/free-solid-svg-icons';
	import ExternalLink from '#lib/components/ExternalLink.svelte';

	interface Link {
		id: number;
		url: string;
		note: string | null;
	}

	interface Props {
		kind: 'work_experience' | 'work_experience_project' | 'side_project';
		id: number;
		/** After a link is added or removed, for a page that counts them (a project's tab bar). */
		onChanged?: () => void;
	}

	let { kind, id, onChanged }: Props = $props();

	const noun = $derived(kind === 'work_experience' ? 'role' : 'project');
	const base = $derived(`/api/related-links/${kind}/${id}`);

	let links = $state<Link[]>([]);
	let loaded = $state(false);
	let error = $state<string | null>(null);
	let busy = $state(false);

	/** The link being edited, by id, or 'new' for the add form. */
	let editing = $state<number | 'new' | null>(null);
	let draftUrl = $state('');
	let draftNote = $state('');

	// Read again when the entry changes: the role page stays mounted when a link
	// moves it to another role.
	$effect(() => {
		const url = base;
		loaded = false;
		editing = null;
		void fetch(url)
			.then(async (res) => {
				if (!res.ok) throw new Error();
				const body = (await res.json()) as { links: Link[] };
				if (url === base) links = body.links;
			})
			.catch(() => (error = "Couldn't load the related links."))
			.finally(() => (loaded = true));
	});

	function startEdit(target: Link | 'new') {
		error = null;
		editing = target === 'new' ? 'new' : target.id;
		draftUrl = target === 'new' ? '' : target.url;
		draftNote = target === 'new' ? '' : (target.note ?? '');
	}

	async function messageOf(res: Response): Promise<string> {
		const body = await res.json().catch(() => null);
		return body?.message ?? body?.error ?? "Couldn't save the link.";
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (busy || editing === null) return;
		busy = true;
		error = null;
		const isNew = editing === 'new';
		try {
			const res = await fetch(isNew ? base : `${base}/${editing}`, {
				method: isNew ? 'POST' : 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ url: draftUrl, note: draftNote })
			});
			if (!res.ok) {
				error = await messageOf(res);
				return;
			}
			const { link } = (await res.json()) as { link: Link };
			links = isNew ? [...links, link] : links.map((l) => (l.id === link.id ? link : l));
			editing = null;
			if (isNew) onChanged?.();
		} catch {
			error = "Couldn't save the link.";
		} finally {
			busy = false;
		}
	}

	async function remove(link: Link) {
		if (busy) return;
		busy = true;
		error = null;
		try {
			const res = await fetch(`${base}/${link.id}`, { method: 'DELETE' });
			if (!res.ok) {
				error = await messageOf(res);
				return;
			}
			links = links.filter((l) => l.id !== link.id);
			if (editing === link.id) editing = null;
			onChanged?.();
		} catch {
			error = "Couldn't remove the link.";
		} finally {
			busy = false;
		}
	}

	const flipMs = 150;

	function handleConsider(e: CustomEvent<{ items: Link[] }>) {
		links = e.detail.items;
	}

	async function handleFinalize(e: CustomEvent<{ items: Link[] }>) {
		const before = links;
		links = e.detail.items;
		if (busy) return;
		busy = true;
		error = null;
		try {
			const res = await fetch(base, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ order: links.map((l) => l.id) })
			});
			if (!res.ok) {
				error = await messageOf(res);
				links = before;
				return;
			}
			links = ((await res.json()) as { links: Link[] }).links;
		} catch {
			error = "Couldn't save the new order.";
			links = before;
		} finally {
			busy = false;
		}
	}

	/** The address without its scheme, which is noise in a list of links. */
	function shown(url: string): string {
		return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
	}

	const inputClass =
		'w-full rounded-md border border-[var(--dash-border)] px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none';
</script>

{#snippet editor()}
	<!-- novalidate: a bare host is a fine answer (the server puts https:// in
	     front, as the entry's own URL fields do), and the browser's url check
	     would refuse the submit without saying why. -->
	<form
		onsubmit={save}
		novalidate
		class="space-y-2 rounded-lg border border-[var(--dash-border)] p-3"
	>
		<div>
			<label for="related-link-url" class="mb-1 block text-xs font-medium text-[var(--dash-text)]">
				Web address
			</label>
			<!-- svelte-ignore a11y_autofocus -->
			<input
				id="related-link-url"
				type="url"
				autocomplete="off"
				autofocus
				bind:value={draftUrl}
				placeholder="https://example.com"
				class={inputClass}
			/>
		</div>
		<div>
			<label for="related-link-note" class="mb-1 block text-xs font-medium text-[var(--dash-text)]">
				What is it?
			</label>
			<input
				id="related-link-note"
				autocomplete="off"
				bind:value={draftNote}
				maxlength={500}
				placeholder="e.g. The agency that built the app's front end; I built the API it used"
				class={inputClass}
			/>
		</div>
		<div class="flex gap-2">
			<button
				type="submit"
				disabled={busy || !draftUrl.trim()}
				class="rounded-md bg-[var(--dash-primary)] px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-[var(--dash-primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
			>
				{busy ? 'Saving…' : editing === 'new' ? 'Add link' : 'Save'}
			</button>
			<button
				type="button"
				onclick={() => (editing = null)}
				class="rounded-md border border-[var(--dash-border)] px-3 py-1.5 text-sm text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)]"
			>
				Cancel
			</button>
		</div>
	</form>
{/snippet}

<div>
	<h2 class="mb-1 text-lg font-semibold text-[var(--dash-text)]">Related links</h2>
	<p class="mb-4 text-sm text-[var(--dash-text-secondary)]">
		Other pages about this {noun} that aren't its own site: the agency you worked with, a product it ran
		on, an article about it. They don't print on your CVs. Your stories show them, and the AI reads your
		note on what each page is when it writes a story about this {noun}.
	</p>

	{#if loaded && links.length > 0}
		<ul
			class="mb-3 space-y-2"
			use:dragHandleZone={{
				items: links,
				flipDurationMs: flipMs,
				type: `related-links-${kind}-${id}`,
				dragDisabled: busy || editing !== null || links.length < 2,
				dropTargetStyle: {}
			}}
			onconsider={handleConsider}
			onfinalize={handleFinalize}
		>
			{#each links as link (link.id)}
				<li animate:flip={{ duration: flipMs }}>
					{#if editing === link.id}
						{@render editor()}
					{:else}
						<div
							class="flex items-start gap-3 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] px-4 py-3"
						>
							{#if links.length > 1}
								<span
									use:dragHandle
									class="-ml-1 cursor-grab touch-none p-1 text-[var(--dash-text-muted)] hover:text-[var(--dash-text-secondary)] active:cursor-grabbing"
									aria-label="Drag to reorder this link"
									title="Drag to reorder"
								>
									<FontAwesomeIcon icon={faGripVertical} class="h-3.5 w-3.5" />
								</span>
							{/if}
							<div class="min-w-0 flex-1">
								<ExternalLink href={link.url} class="dash-link block truncate text-sm">
									{shown(link.url)}
								</ExternalLink>
								{#if link.note}
									<p class="mt-0.5 text-sm text-[var(--dash-text-secondary)]">{link.note}</p>
								{/if}
							</div>
							<button
								type="button"
								onclick={() => startEdit(link)}
								disabled={busy}
								class="p-1 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)] disabled:opacity-50"
								title="Edit this link"
								aria-label="Edit this link"
							>
								<FontAwesomeIcon icon={faPen} class="h-3.5 w-3.5" />
							</button>
							<button
								type="button"
								onclick={() => remove(link)}
								disabled={busy}
								class="p-1 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-error)] disabled:opacity-50"
								title="Remove this link"
								aria-label="Remove this link"
							>
								<FontAwesomeIcon icon={faTrash} class="h-3.5 w-3.5" />
							</button>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	{#if error}
		<p class="mb-2 text-sm text-[var(--dash-error)]">{error}</p>
	{/if}

	{#if editing === 'new'}
		{@render editor()}
	{:else if loaded}
		<button
			type="button"
			onclick={() => startEdit('new')}
			class="flex items-center gap-1 text-sm text-[var(--dash-primary)] hover:text-[var(--dash-primary-hover)]"
		>
			<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
			Add a link
		</button>
	{/if}
</div>
