<script lang="ts">
	/**
	 * One language, edited where it is listed.
	 *
	 * A language is a name and a level, and the usual edit is the level, so the
	 * row is the editor: both save as they change, like the fields on a role's
	 * page. The name's translations and deleting it are behind the row's menu.
	 */
	import { untrack } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faEllipsis, faGlobe, faLanguage, faTrash } from '@fortawesome/free-solid-svg-icons';
	import { autoSaveField, patchBody, recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import FieldHistory from '#lib/components/FieldHistory.svelte';
	import TranslatableField from '#lib/components/TranslatableField.svelte';
	import { clickOutside, keepInView } from '#lib/actions/popover.ts';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { fieldHistory } from '#lib/stores/field-history.svelte.ts';
	import Card from '../../../components/Card.svelte';

	interface Props {
		language: { id: number; name: string | null; proficiency: string | null };
		proficiencyOptions: { value: string; label: string }[];
		onDelete: (id: number) => void;
	}

	let { language, proficiencyOptions, onDelete }: Props = $props();

	// Seeded once, and follows `language` (`follow`): a change applied by an
	// agent mounts the page again.
	const loaded = untrack(() => language);

	type LanguageFields = { name: string; proficiency: string };
	const fieldsOf = (l: Props['language']): LanguageFields => ({
		name: l.name || '',
		proficiency: l.proficiency || ''
	});
	const initial = fieldsOf(loaded);
	let name = $state(initial.name);
	let proficiency = $state(initial.proficiency);
	let menuOpen = $state(false);
	let translating = $state(false);

	const field = autoSaveField<LanguageFields>({
		armOnInteraction: true,
		initial: { ...initial },
		follow: () => fieldsOf(language),
		save: async (v, prev) => {
			const body = patchBody(
				{ name: v.name, proficiency: v.proficiency || null },
				{ name: prev.name, proficiency: prev.proficiency || null }
			);
			if (!body) return;
			const response = await fetch(`/api/profile-section/language/${loaded.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!response.ok) {
				const failed = await response.json().catch(() => ({}));
				throw new Error(failed.message || failed.error || `Save failed (${response.status})`);
			}
			fieldHistory.saved('language', loaded.id);
		},
		equal: recordsEqual,
		debounceMs: 700
	});
	$effect(() => field.set({ name, proficiency }));
</script>

<Card class="p-3 sm:p-4">
	<div class="flex flex-wrap items-center gap-3" use:armOn={field.arm}>
		<div
			class="hidden h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-[var(--dash-bg)] sm:flex"
		>
			<FontAwesomeIcon icon={faGlobe} class="h-5 w-5 text-[var(--dash-primary)]" />
		</div>

		<div class="group/field flex min-w-0 flex-1 items-center gap-1">
			<input
				type="text"
				bind:value={name}
				required
				aria-label="Language"
				placeholder="Language"
				class="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1.5 font-medium text-[var(--dash-text)] transition-colors hover:border-[var(--dash-border)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
			/>
			<FieldHistory
				entity="language"
				id={loaded.id}
				field="name"
				label="Language"
				onrestore={(v) => (name = v)}
			/>
		</div>

		<select
			bind:value={proficiency}
			aria-label="Proficiency of {name || 'this language'}"
			class="rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1.5 text-sm text-[var(--dash-text)] focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
		>
			<option value="">No level</option>
			{#each proficiencyOptions as option (option.value)}
				<option value={option.value}>{option.label}</option>
			{/each}
		</select>

		<AutoSaveIndicator {field} />

		<div class="relative">
			<button
				type="button"
				onclick={() => (menuOpen = !menuOpen)}
				aria-label="More for {name || 'this language'}"
				aria-expanded={menuOpen}
				class="cursor-pointer p-1.5 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
			>
				<FontAwesomeIcon icon={faEllipsis} class="h-4 w-4" />
			</button>
			{#if menuOpen}
				<div
					use:clickOutside={() => (menuOpen = false)}
					use:keepInView
					class="absolute top-full right-0 z-50 mt-1 w-48 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] py-1 shadow-lg"
				>
					<button
						type="button"
						onclick={() => {
							menuOpen = false;
							translating = !translating;
						}}
						class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--dash-text)] hover:bg-[var(--dash-bg)]"
					>
						<FontAwesomeIcon icon={faLanguage} class="h-3.5 w-3.5" />
						{translating ? 'Hide translations' : 'Translate the name'}
					</button>
					<button
						type="button"
						onclick={() => {
							menuOpen = false;
							onDelete(loaded.id);
						}}
						class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-500 hover:bg-red-500/10"
					>
						<FontAwesomeIcon icon={faTrash} class="h-3.5 w-3.5" />
						Delete
					</button>
				</div>
			{/if}
		</div>
	</div>

	{#if translating}
		<div class="mt-3 border-t border-[var(--dash-border)] pt-3">
			<TranslatableField
				entity="language"
				id={loaded.id}
				field="name"
				label="Language"
				required
				bind:value={name}
				hint="Resumes in other languages localize this name automatically; a translation here overrides it."
			/>
		</div>
	{/if}
</Card>
