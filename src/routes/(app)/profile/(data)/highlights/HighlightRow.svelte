<script lang="ts">
	/**
	 * One line of the page's two lists: a text and an icon name, saved as you type
	 * once the pencil has opened them.
	 */
	import { untrack } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCheck, faPencil, faTrash } from '@fortawesome/free-solid-svg-icons';
	import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
	import { autoSaveField, patchBody, recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import FieldHistory from '#lib/components/FieldHistory.svelte';
	import { iconFor } from '#lib/components/PortfolioSite/showcase/icons.ts';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { fieldHistory } from '#lib/stores/field-history.svelte.ts';
	import Card from '../../../components/Card.svelte';

	interface Props {
		highlight: {
			id: number;
			text: string | null;
			icon_name: string | null;
			fa_icon: string | null;
		};
		fallbackIcon: IconDefinition;
		onDelete: (id: number) => void;
	}

	let { highlight, fallbackIcon, onDelete }: Props = $props();

	// Seeded once, and follows `highlight` (`follow`): a change applied by an
	// agent mounts the page again.
	const loaded = untrack(() => highlight);

	type Fields = { text: string; icon: string };
	const fieldsOf = (h: Props['highlight']): Fields => ({
		text: h.text || '',
		icon: h.icon_name || ''
	});
	const bodyOf = (v: Fields) => ({ text: v.text.trim(), icon_name: v.icon.trim() || null });
	const initial = fieldsOf(loaded);
	let text = $state(initial.text);
	let iconName = $state(initial.icon);
	let editing = $state(false);

	const icon = $derived(iconFor(iconName.trim() || loaded.fa_icon));

	const field = autoSaveField<Fields>({
		armOnInteraction: true,
		initial: { ...initial },
		follow: () => fieldsOf(highlight),
		save: async (v, prev) => {
			const body = patchBody(bodyOf(v), bodyOf(prev));
			if (!body) return;
			const response = await fetch(`/api/profile-section/highlight/${loaded.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!response.ok) {
				const failed = await response.json().catch(() => ({}));
				throw new Error(failed.message || failed.error || `Save failed (${response.status})`);
			}
			fieldHistory.saved('highlight', loaded.id);
		},
		// An Undo reaches the inputs here, but not over something typed since.
		onSaved: (v) => {
			if (!recordsEqual(field.value, v)) return;
			if (text.trim()) text = v.text;
			iconName = v.icon;
		},
		equal: recordsEqual,
		debounceMs: 700
	});
	// A line needs a text, so an emptied box keeps the last one until it has another.
	$effect(() =>
		field.set({ text: text.trim() ? text : untrack(() => field.value.text), icon: iconName })
	);

	function done() {
		if (!text.trim()) text = field.value.text;
		field.flush();
		editing = false;
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' || e.key === 'Escape') done();
	}

	const inputClass =
		'w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none';
	const labelClass = 'block text-sm font-medium text-[var(--dash-text)]';
</script>

<Card padding="md">
	{#if editing}
		<div use:armOn={field.arm}>
			<div class="grid grid-cols-1 gap-4 md:grid-cols-4">
				<div class="group/field md:col-span-3">
					<div class="mb-1 flex items-center justify-between gap-2">
						<label for="edit-text-{loaded.id}" class={labelClass}>
							Text <span class="text-[var(--dash-error)]">*</span>
						</label>
						<FieldHistory
							entity="highlight"
							id={loaded.id}
							field="text"
							label="Text"
							onrestore={(v) => (text = v)}
						/>
					</div>
					<input
						type="text"
						id="edit-text-{loaded.id}"
						bind:value={text}
						required
						onblur={field.flush}
						{onkeydown}
						class={inputClass}
					/>
				</div>

				<div class="group/field">
					<div class="mb-1 flex items-center justify-between gap-2">
						<label for="edit-icon-{loaded.id}" class={labelClass}>Icon Name</label>
						<FieldHistory
							entity="highlight"
							id={loaded.id}
							field="icon_name"
							label="Icon Name"
							onrestore={(v) => (iconName = v)}
						/>
					</div>
					<input
						type="text"
						id="edit-icon-{loaded.id}"
						bind:value={iconName}
						onblur={field.flush}
						{onkeydown}
						class={inputClass}
					/>
				</div>
			</div>

			<div class="mt-4 flex items-center justify-end gap-3">
				<AutoSaveIndicator {field} idleLabel="Saves as you type" />
				<button
					type="button"
					onclick={done}
					class="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-600 transition-colors hover:border-emerald-500/50 hover:bg-emerald-500/20 hover:text-emerald-700"
				>
					<FontAwesomeIcon icon={faCheck} class="h-3 w-3" />
					Done
				</button>
			</div>
		</div>
	{:else}
		<div class="flex items-center justify-between">
			<div class="flex items-center gap-4">
				<div
					class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--dash-bg)]"
				>
					<FontAwesomeIcon icon={icon ?? fallbackIcon} class="h-5 w-5 text-[var(--dash-primary)]" />
				</div>
				<div>
					<p class="text-[var(--dash-text)]">{text}</p>
					{#if iconName.trim()}
						<p class="text-sm text-[var(--dash-text-secondary)]">
							Icon: {iconName}
							{#if !icon}
								<span>(not one the portfolio site has, so it shows no icon there)</span>
							{/if}
						</p>
					{/if}
				</div>
			</div>

			<div class="flex items-center gap-2">
				<AutoSaveIndicator {field} />
				<button
					type="button"
					onclick={() => (editing = true)}
					class="p-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
					aria-label="Edit"
				>
					<FontAwesomeIcon icon={faPencil} class="h-4 w-4" />
				</button>
				<button
					type="button"
					onclick={() => onDelete(loaded.id)}
					class="p-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-error)]"
					aria-label="Delete"
				>
					<FontAwesomeIcon icon={faTrash} class="h-4 w-4" />
				</button>
			</div>
		</div>
	{/if}
</Card>
