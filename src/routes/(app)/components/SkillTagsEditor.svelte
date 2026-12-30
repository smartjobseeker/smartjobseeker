<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheck,
		faCircleNotch,
		faGripVertical,
		faPlus,
		faTags,
		faTrash,
		faXmark
	} from '@fortawesome/free-solid-svg-icons';
	import { dndzone } from 'svelte-dnd-action';
	import { flip } from 'svelte/animate';
	import { clickOutside, keepInView } from '#lib/actions/popover.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import FieldHistory from '#lib/components/FieldHistory.svelte';
	import ShowOnSwitches from '#lib/components/ShowOnSwitches.svelte';
	import VersionTagPicker from '#lib/components/VersionTagPicker.svelte';
	import VisibilityMark from '#lib/components/VisibilityMark.svelte';
	import { isHiddenFromDocuments, setShownOn, versionTagsOf } from '#lib/profile-visibility.ts';
	import { NamedRows } from './named-rows.svelte.ts';

	export interface SkillItem {
		/** Absent until it is stored. */
		id?: number;
		name: string;
		level?: string;
		yearsExperience?: number;
		tags?: string[] | null;
	}

	/** What is saved of a skill, with null for what is not filled in. */
	export interface SkillValue {
		name: string;
		level: string | null;
		yearsExperience: number | null;
		tags: string[] | null;
	}

	export interface LevelOption {
		value: string;
		label: string;
	}

	const defaultLevelOptions: LevelOption[] = [
		{ value: 'expert', label: 'Expert' },
		{ value: 'proficient', label: 'Proficient' },
		{ value: 'intermediate', label: 'Intermediate' },
		{ value: 'beginner', label: 'Beginner' }
	];

	interface Props {
		skills: SkillItem[];
		levelOptions?: LevelOption[];
		versionSlugs?: string[];
		hasAnyLevel?: boolean;
		hasAnyExperience?: boolean;
		hasAnyVersionTags?: boolean;
		showLevel?: boolean;
		showExperience?: boolean;
		showVersionTags?: boolean;
		/**
		 * Whether the list draws its own Level, Experience and Versions switches.
		 * The skills page draws one set for all its categories instead, since
		 * the switches were the same three settings in every category anyway.
		 */
		viewSwitches?: boolean;
		/**
		 * Store one skill, new or not, and throw if it fails. Giving it makes the
		 * popup save as you type: Done only closes it. Without it (the
		 * profile-create wizard, where nothing is stored yet) the popup has a Save
		 * and a Cancel.
		 */
		onsave?: (skill: SkillItem, value: SkillValue, previous: SkillValue) => Promise<void>;
		onremove?: (skill: SkillItem) => void;
		/** Awaited: reorder mode stays open, spinning, until the write lands. */
		onreorder?: (skills: SkillItem[]) => void | Promise<void>;
	}

	let {
		skills = $bindable(),
		levelOptions: _levelOptions = defaultLevelOptions,
		versionSlugs = [],
		hasAnyLevel,
		hasAnyExperience,
		hasAnyVersionTags,
		showLevel = $bindable(false),
		showExperience = $bindable(false),
		showVersionTags = $bindable(false),
		viewSwitches = true,
		onsave,
		onremove,
		onreorder
	}: Props = $props();
	// Links the edit popover's labels to its fields.
	const uid = $props.id();

	let levelOptions = $derived(_levelOptions.length > 0 ? _levelOptions : defaultLevelOptions);

	// When used standalone (without parent), derive visibility from local skills
	let showLevelToggle = $derived(hasAnyLevel ?? skills.some((s) => s.level));
	let showExperienceToggle = $derived(hasAnyExperience ?? skills.some((s) => s.yearsExperience));
	let showVersionTagsToggle = $derived(hasAnyVersionTags ?? versionSlugs.length > 0);

	let editingIndex = $state<number | null>(null);
	let editingSnapshot = $state<SkillItem | null>(null);
	let editingIsNew = $state(false);
	let showVersionTags_popup = $state(false);

	// Reorder mode belongs to this list alone. Dragging mutates `skills` as it
	// goes, so leaving the mode without saving restores the snapshot taken on
	// the way in; a save clears the snapshot first, because the dragged order is
	// now the stored one.
	let reorderMode = $state(false);
	let reorderSnapshot = $state<SkillItem[] | null>(null);
	let reorderSaving = $state(false);
	let orderSaved = $state(false);
	let savedFlashTimer: ReturnType<typeof setTimeout> | undefined;

	onDestroy(() => clearTimeout(savedFlashTimer));

	function startReorder() {
		if (editingIndex !== null) confirmEditing();
		// The order alone: the skills stay the same objects, which their saves are kept by.
		reorderSnapshot = [...skills];
		reorderMode = true;
	}

	function exitReorder() {
		if (reorderSnapshot) skills = reorderSnapshot;
		reorderSnapshot = null;
		reorderMode = false;
	}

	/**
	 * Save the dragged order, then leave reorder mode — the pills going back to
	 * their normal state is half the confirmation, the pill beside the Reorder
	 * toggle is the other half. Failures are the caller's to report; the mode
	 * closes either way, over an order the caller has reloaded from the server.
	 */
	async function confirmReorder() {
		reorderSaving = true;
		try {
			await onreorder?.(skills);
		} finally {
			reorderSaving = false;
		}
		reorderSnapshot = null;
		reorderMode = false;
		orderSaved = true;
		clearTimeout(savedFlashTimer);
		savedFlashTimer = setTimeout(() => (orderSaved = false), 3000);
	}

	let editingSkillTags = $derived(editingIndex === null ? [] : (skills[editingIndex]?.tags ?? []));

	/** Whether the popup saves as you type, or waits for its Save button. */
	const live = $derived(onsave !== undefined);

	const saves = new NamedRows<SkillItem, SkillValue>({
		read: (skill) => ({
			name: skill.name,
			level: skill.level || null,
			yearsExperience: skill.yearsExperience ?? null,
			tags: skill.tags?.length ? [...skill.tags] : null
		}),
		write: (skill, value) => {
			skill.name = value.name;
			skill.level = value.level ?? undefined;
			skill.yearsExperience = value.yearsExperience ?? undefined;
			skill.tags = value.tags;
		},
		save: async (skill, value, previous) => onsave?.(skill, value, previous)
	});

	/** The skill in the open popup, when that saves as you type. */
	let liveSkill = $state.raw<SkillItem | null>(null);

	$effect(() => {
		if (liveSkill) saves.changed(liveSkill);
	});

	// A reload puts new objects in the list. The popup goes on with the new one of
	// the same skill, or closes when it is gone.
	$effect(() => {
		const rows = [...skills];
		untrack(() => {
			if (liveSkill && !rows.includes(liveSkill)) {
				const id = liveSkill.id;
				const index = id === undefined ? -1 : rows.findIndex((s) => s.id === id);
				if (index >= 0) {
					editingIndex = index;
					liveSkill = rows[index];
					saves.open(liveSkill);
				} else {
					editingIndex = null;
					liveSkill = null;
					popEditHistory();
				}
			}
			saves.keepOnly(rows);
		});
	});

	/** A click on a switch or a chip is saved right away, not after a pause. */
	function saveNow() {
		if (!liveSkill) return;
		saves.changed(liveSkill);
		saves.flush(liveSkill);
	}

	function toggleTemplate(type: string, shown: boolean) {
		changeTags(setShownOn(editingSkillTags, type, shown));
	}

	/** Version tags worth badging on the pill — the switches cover the rest. */
	function versionTagCount(tags: string[] | null | undefined): number {
		return versionTagsOf(tags).length;
	}

	function changeTags(tags: string[]) {
		if (editingIndex === null) return;
		skills[editingIndex].tags = tags.length > 0 ? tags : null;
		saveNow();
	}

	// Reactive wrapper for dndzone (needs id field). Assignable, because the drag
	// handlers below write the in-flight order straight back into it; a change to
	// `skills` re-derives it, which is what ends a drag.
	let dndWrapped = $derived<{ id: string; skill: SkillItem }[]>(
		skills.map((skill, i) => ({ id: skill.id ? String(skill.id) : `new-${i}`, skill }))
	);

	const flipDurationMs = 150;

	function handleDndConsider(e: CustomEvent<{ items: typeof dndWrapped }>) {
		dndWrapped = e.detail.items;
	}

	function handleDndFinalize(e: CustomEvent<{ items: typeof dndWrapped }>) {
		dndWrapped = e.detail.items;
		// Map back to skills array (don't save yet — wait for confirm)
		skills = dndWrapped.map((w) => w.skill);
	}

	function getLevelLabel(value: string): string {
		return levelOptions.find((o) => o.value === value)?.label || value;
	}

	const levelColors: Record<string, string> = {
		expert: 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30',
		proficient: 'bg-blue-500/15 text-blue-600 border-blue-500/30',
		intermediate: 'bg-amber-500/15 text-amber-600 border-amber-500/30',
		beginner: 'bg-gray-500/15 text-gray-600 border-gray-500/30'
	};

	// Track whether we pushed a history entry for the current popup
	let historyPushed = $state(false);

	function pushEditHistory() {
		history.pushState({ skillEdit: true }, '');
		historyPushed = true;
	}

	function popEditHistory() {
		if (historyPushed) {
			historyPushed = false;
			history.back();
		}
	}

	function handlePopState() {
		if (editingIndex !== null) {
			historyPushed = false; // Already popped by the browser
			confirmEditing();
		}
	}

	$effect(() => {
		window.addEventListener('popstate', handlePopState);
		return () => window.removeEventListener('popstate', handlePopState);
	});

	function startEditing(index: number) {
		if (reorderMode) return;
		editingSnapshot = {
			...skills[index],
			tags: skills[index].tags ? [...skills[index].tags] : null
		};
		editingIsNew = false;
		editingIndex = index;
		startSaving();
		// Auto-expand only for tags the section actually lists — a profile-only
		// skill's exclusion pair lives on the switch, not in here.
		showVersionTags_popup = versionTagCount(skills[index].tags) > 0;
		pushEditHistory();
	}

	function startSaving() {
		if (!live || editingIndex === null) return;
		liveSkill = skills[editingIndex];
		saves.open(liveSkill);
	}

	/** A skill just added has no name yet: the popup's first job is to get one. */
	function focusWhenNew(input: HTMLInputElement) {
		if (editingIsNew) input.focus();
	}

	function addSkill() {
		skills = [...skills, { name: '' }];
		editingIndex = skills.length - 1;
		editingSnapshot = null;
		editingIsNew = true;
		startSaving();
		showVersionTags_popup = false;
		pushEditHistory();
	}

	/** Save, Done, Enter and a click outside. */
	function confirmEditing() {
		if (editingIndex === null) return;
		const skill = skills[editingIndex];
		liveSkill = null;
		if (live ? !saves.close(skill) : !skill.name.trim()) {
			skills = skills.filter((s) => s !== skill);
		}
		editingIndex = null;
		editingSnapshot = null;
		popEditHistory();
	}

	/** Cancel and Escape. What saves as you type is saved already, so that only closes. */
	function cancelEditing() {
		if (live) return confirmEditing();
		if (editingIndex === null) return;
		if (editingIsNew) {
			skills = skills.filter((_, i) => i !== editingIndex);
		} else if (editingSnapshot) {
			skills[editingIndex] = { ...editingSnapshot };
		}
		editingIndex = null;
		editingSnapshot = null;
		popEditHistory();
	}

	function removeSkill(index: number) {
		if (!confirm('Remove this skill?')) return;
		const removed = skills[index];
		saves.forget(removed);
		if (liveSkill === removed) liveSkill = null;
		skills = skills.filter((_, i) => i !== index);
		if (editingIndex === index) {
			editingIndex = null;
			popEditHistory();
		}
		onremove?.(removed);
	}
</script>

<!-- Legend bar -->
<div class="mb-2 flex items-center gap-1.5">
	{#if viewSwitches && showLevelToggle}
		<button
			type="button"
			onclick={() => (showLevel = !showLevel)}
			class="
        inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition-colors {showLevel
				? 'border-blue-500/30 bg-blue-500/15 text-blue-700'
				: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text-muted)]'}
      "
		>
			<span
				class="inline-block h-1.5 w-1.5 rounded-full transition-colors {showLevel
					? 'bg-blue-500'
					: 'bg-[var(--dash-text-muted)]/30'}"
			></span>
			Level
		</button>
	{/if}
	{#if viewSwitches && showExperienceToggle}
		<button
			type="button"
			onclick={() => (showExperience = !showExperience)}
			class="
        inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition-colors {showExperience
				? 'border-purple-500/30 bg-purple-500/15 text-purple-700'
				: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text-muted)]'}
      "
		>
			<span
				class="inline-block h-1.5 w-1.5 rounded-full transition-colors {showExperience
					? 'bg-purple-500'
					: 'bg-[var(--dash-text-muted)]/30'}"
			></span>
			Experience
		</button>
	{/if}
	{#if viewSwitches && showVersionTagsToggle}
		<button
			type="button"
			onclick={() => (showVersionTags = !showVersionTags)}
			class="
        inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition-colors {showVersionTags
				? 'border-teal-500/30 bg-teal-500/15 text-teal-700'
				: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text-muted)]'}
      "
		>
			<span
				class="inline-block h-1.5 w-1.5 rounded-full transition-colors {showVersionTags
					? 'bg-teal-500'
					: 'bg-[var(--dash-text-muted)]/30'}"
			></span>
			Versions
		</button>
	{/if}
	{#if skills.length > 1}
		<button
			type="button"
			onclick={() => (reorderMode ? exitReorder() : startReorder())}
			class="
        inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition-colors {reorderMode
				? 'border-amber-500/30 bg-amber-500/15 text-amber-700'
				: 'border-[var(--dash-border)] bg-[var(--dash-bg)] text-[var(--dash-text-muted)]'}
      "
		>
			<span
				class="inline-block h-1.5 w-1.5 rounded-full transition-colors {reorderMode
					? 'bg-amber-500'
					: 'bg-[var(--dash-text-muted)]/30'}"
			></span>
			Reorder
		</button>
	{/if}
	<!-- Outlives reorder mode on purpose: the save is what closes it, so the
	     confirmation has to be somewhere that is still on screen afterwards. -->
	{#if reorderSaving}
		<span class="inline-flex items-center gap-1 text-[10px] text-[var(--dash-text-muted)]">
			<FontAwesomeIcon icon={faCircleNotch} spin class="h-2.5 w-2.5" />
			Saving…
		</span>
	{:else if orderSaved}
		<span class="inline-flex items-center gap-1 text-[10px] text-[var(--dash-success)]">
			<FontAwesomeIcon icon={faCheck} class="h-2.5 w-2.5" />
			Order saved
		</span>
	{/if}
</div>

{#if reorderMode}
	<div
		class="flex flex-wrap gap-2"
		use:dndzone={{ items: dndWrapped, flipDurationMs, type: 'skills' }}
		onconsider={handleDndConsider}
		onfinalize={handleDndFinalize}
	>
		{#each dndWrapped as item (item.id)}
			{@const profileOnly = isHiddenFromDocuments(item.skill.tags)}
			<div animate:flip={{ duration: flipDurationMs }}>
				<div
					class="
            flex cursor-grab items-center gap-1.5 rounded-lg border border-[var(--dash-primary)]/20 bg-[var(--dash-primary)]/5 px-3.5 py-1.5 text-sm active:cursor-grabbing {profileOnly
						? 'opacity-60'
						: ''}
          "
				>
					<FontAwesomeIcon icon={faGripVertical} class="h-3 w-3 text-[var(--dash-text-muted)]" />
					<span class="text-[var(--dash-text)]">{item.skill.name || 'new skill'}</span>
					<VisibilityMark tags={item.skill.tags} />
					{#if showLevel && item.skill.level}
						<span
							class="
                rounded border px-1.5 py-0.5 text-[10px] font-medium {levelColors[item.skill.level]}
              "
						>
							{getLevelLabel(item.skill.level)}
						</span>
					{/if}
					{#if showExperience && item.skill.yearsExperience}
						<span
							class="rounded border border-purple-500/30 bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-medium text-purple-600"
						>
							{item.skill.yearsExperience}y
						</span>
					{/if}
					{#if showVersionTags && versionTagCount(item.skill.tags) > 0}
						<span
							class="inline-flex items-center gap-1 rounded border border-teal-500/30 bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-medium text-teal-600"
							title={item.skill.tags!.join(', ')}
						>
							<FontAwesomeIcon icon={faTags} class="h-2 w-2" />
							{versionTagCount(item.skill.tags)}
						</span>
					{/if}
				</div>
			</div>
		{/each}
	</div>
	<div class="mt-2 flex items-center justify-end gap-2">
		<span class="text-xs text-[var(--dash-text-muted)]">Reorder Skills</span>
		<button
			type="button"
			onclick={exitReorder}
			disabled={reorderSaving}
			class="rounded-lg border border-[var(--dash-border)] px-3 py-1 text-xs text-[var(--dash-text)] transition-colors hover:bg-[var(--dash-bg)] disabled:opacity-70"
		>
			Cancel
		</button>
		<button
			type="button"
			onclick={confirmReorder}
			disabled={reorderSaving}
			class="inline-flex items-center gap-1.5 rounded-lg bg-[var(--dash-success)] px-3 py-1 text-xs text-white transition-colors hover:opacity-90 disabled:opacity-70"
		>
			{#if reorderSaving}<FontAwesomeIcon icon={faCircleNotch} spin class="h-3 w-3" />{/if}
			Save
		</button>
	</div>
{:else}
	<div class="flex flex-wrap gap-2">
		{#each skills as skill, index (index)}
			{@const profileOnly = isHiddenFromDocuments(skill.tags)}
			{@const saveError = saves.status(skill)?.error}
			<div class="relative">
				<button
					type="button"
					onclick={() => startEditing(index)}
					title={saveError ?? undefined}
					class="
            flex items-center gap-1.5 rounded-lg border border-[var(--dash-primary)]/20 bg-[var(--dash-primary)]/5 px-3.5 py-1.5 text-sm transition-colors hover:border-[var(--dash-primary)]/40 {profileOnly
						? 'opacity-60'
						: ''}
          "
				>
					<span class={saveError ? 'text-[var(--dash-error)]' : 'text-[var(--dash-text)]'}>
						{skill.name || 'new skill'}
					</span>
					<VisibilityMark tags={skill.tags} />
					{#if showLevel && skill.level}
						<span
							class="
                rounded border px-1.5 py-0.5 text-[10px] font-medium {levelColors[skill.level]}
              "
						>
							{getLevelLabel(skill.level)}
						</span>
					{/if}
					{#if showExperience && skill.yearsExperience}
						<span
							class="rounded border border-purple-500/30 bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-medium text-purple-600"
						>
							{skill.yearsExperience}y
						</span>
					{/if}
					{#if showVersionTags && versionTagCount(skill.tags) > 0}
						<span
							class="inline-flex items-center gap-1 rounded border border-teal-500/30 bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-medium text-teal-600"
							title={skill.tags!.join(', ')}
						>
							<FontAwesomeIcon icon={faTags} class="h-2 w-2" />
							{versionTagCount(skill.tags)}
						</span>
					{/if}
				</button>

				{#if editingIndex === index}
					<!-- Mobile backdrop -->
					<div class="fixed inset-0 z-40 bg-black/30 sm:hidden"></div>
					<div
						use:clickOutside={confirmEditing}
						use:keepInView
						class="absolute top-full left-0 z-50 mt-1 w-64 space-y-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-3 shadow-lg"
					>
						<div class="group/field">
							<div class="mb-1 flex items-center justify-between gap-2">
								<label
									for="{uid}-{index}-name"
									class="block text-[10px] tracking-wide text-[var(--dash-text-muted)] uppercase"
								>
									Name
								</label>
								<FieldHistory
									entity="skill"
									id={skill.id ?? 0}
									field="name"
									label="Name"
									staged={!live}
									onrestore={(v) => (skills[index].name = v)}
								/>
							</div>
							<input
								id="{uid}-{index}-name"
								type="text"
								bind:value={skills[index].name}
								placeholder="Skill name"
								onblur={saveNow}
								{@attach focusWhenNew}
								class="w-full rounded border border-[var(--dash-border)] bg-transparent px-2 py-1.5 text-sm text-[var(--dash-text)] focus:ring-1 focus:ring-[var(--dash-primary)] focus:outline-none"
								onkeydown={(e) => {
									if (e.key === 'Enter') confirmEditing();
									if (e.key === 'Escape') cancelEditing();
								}}
							/>
						</div>
						<div>
							<label
								for="{uid}-{index}-level"
								class="mb-1 block text-[10px] tracking-wide text-[var(--dash-text-muted)] uppercase"
							>
								Level
							</label>
							<select
								id="{uid}-{index}-level"
								bind:value={skills[index].level}
								class="w-full cursor-pointer rounded border border-[var(--dash-border)] bg-transparent px-2 py-1.5 text-sm text-[var(--dash-text)] focus:ring-1 focus:ring-[var(--dash-primary)] focus:outline-none"
							>
								<option value={undefined}>--</option>
								{#each levelOptions as opt, i (i)}
									<option value={opt.value}>{opt.label}</option>
								{/each}
							</select>
						</div>
						<div>
							<label
								for="{uid}-{index}-years"
								class="mb-1 block text-[10px] tracking-wide text-[var(--dash-text-muted)] uppercase"
							>
								Years of experience
							</label>
							<input
								id="{uid}-{index}-years"
								type="number"
								bind:value={skills[index].yearsExperience}
								placeholder="-"
								min="0"
								max="50"
								class="w-full rounded border border-[var(--dash-border)] bg-transparent px-2 py-1.5 text-sm text-[var(--dash-text)] focus:ring-1 focus:ring-[var(--dash-primary)] focus:outline-none"
							/>
						</div>
						<ShowOnSwitches tags={editingSkillTags} ontoggle={toggleTemplate} />

						<VersionTagPicker
							tags={editingSkillTags}
							{versionSlugs}
							onchange={changeTags}
							bind:expanded={showVersionTags_popup}
						/>

						{#if live}
							{@const status = saves.status(skill)}
							<div class="min-h-[1rem] pt-1">
								{#if status}
									<AutoSaveIndicator field={status} idleLabel="Saves as you type" />
								{/if}
							</div>
						{/if}

						<div class="flex items-center justify-between pt-1">
							<button
								type="button"
								onclick={() => removeSkill(index)}
								class="mr-2 flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-500 transition-colors hover:border-red-500/50 hover:bg-red-500/20 hover:text-red-600"
								aria-label="Delete skill"
							>
								<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />
								Delete
							</button>
							<div class="flex gap-1.5">
								{#if !live}
									<button
										type="button"
										onclick={() => cancelEditing()}
										class="flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-text-muted)] hover:text-[var(--dash-text)]"
										aria-label="Cancel"
									>
										<FontAwesomeIcon icon={faXmark} class="h-3 w-3" />
										Cancel
									</button>
								{/if}
								<button
									type="button"
									onclick={() => confirmEditing()}
									class="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-600 transition-colors hover:border-emerald-500/50 hover:bg-emerald-500/20 hover:text-emerald-700"
									aria-label={live ? 'Done' : 'Confirm'}
								>
									<FontAwesomeIcon icon={faCheck} class="h-3 w-3" />
									{live ? 'Done' : 'Save'}
								</button>
							</div>
						</div>
					</div>
				{/if}
			</div>
		{/each}
		<button
			type="button"
			onclick={() => addSkill()}
			class="flex items-center gap-1 rounded-lg border border-dashed border-[var(--dash-border)] px-3 py-1 text-sm text-[var(--dash-primary)] transition-colors hover:border-[var(--dash-primary)]/40 hover:text-[var(--dash-primary-hover)]"
		>
			<FontAwesomeIcon icon={faPlus} class="h-3 w-3" />
			Add
		</button>
	</div>
{/if}
