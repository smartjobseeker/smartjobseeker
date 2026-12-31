<script lang="ts">
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { invalidate } from '$app/navigation';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { roleDetailDep } from '#lib/project-detail.ts';
	import { autoSaveField, patchBody, recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import FieldHistory from '#lib/components/FieldHistory.svelte';
	import { fieldHistory } from '#lib/stores/field-history.svelte.ts';
	import TranslatableField from '#lib/components/TranslatableField.svelte';
	import AchievementsList, { type AchievementItem } from '#lib/components/AchievementsList.svelte';
	import { sectionRows } from '#lib/components/section-rows.svelte.ts';
	import DeleteEntry from '../../../components/DeleteEntry.svelte';
	import TechnologyChips from '../../../components/TechnologyChips.svelte';
	import ConfirmModal from '../../../components/ConfirmModal.svelte';
	import Card from '../../../../components/Card.svelte';
	import { WORK_MODE_OPTIONS } from '#lib/work-mode.ts';

	let { data }: { data: PageData } = $props();

	// Everything below that starts from `data` does so once, at mount: the
	// fields, their auto-save baselines and the row stores are the page's own
	// from then on. The one thing that changes a role under an open editor is a
	// change applied by an agent, and that mounts the page again: the fields
	// and the stores each check their own part, through their `follow`.
	const loaded = untrack(() => data);

	let experience = $derived(data.experience);

	// Every section on this page now saves as you type, through `sectionRows`
	// and `/api/profile-section/…`. What is left of an explicit save is the two
	// reorder modes: a drag is not finished until it is dropped, and an order is
	// one write for the section rather than one per row.
	//
	// The staged-removal sets these used to keep are gone with it. They were the
	// reason technologies and achievements stayed on a button — a delete that
	// only took effect on commit needs a commit — and the replacement is that a
	// delete means it now: immediately for a chip (see TechnologyChips), and
	// behind a confirmation for an achievement, whose text nothing can retype
	// for you.

	// Form states
	const loadedBasics = basicsOf(loaded.experience);
	let editName = $state(loadedBasics.name);
	let editPosition = $state(loadedBasics.position);
	let editLocation = $state(loadedBasics.location);
	let editWorkMode = $state(loadedBasics.workMode);
	let editWebsite = $state(loadedBasics.website);
	let editDescription = $state(loadedBasics.description);
	let editHeadline = $state(loadedBasics.headline);
	let editSummary = $state(loadedBasics.summary);
	let editStartDate = $state(loadedBasics.startDate);
	let editEndDate = $state(loadedBasics.endDate);
	let showDeleteConfirm = $state(false);

	let versionSlugs = $state<string[]>([]);

	/**
	 * The achievements, each row saving itself. The technologies are the same
	 * shape and live in TechnologyChips.
	 *
	 * `tags` is a real field — the version slugs that decide which documents an
	 * entry appears on — so it goes through the same PATCH as the text.
	 * `sectionRows` compares arrays by element, or rebuilding the tag list on
	 * every keystroke in the text beside it would rewrite the tags each time.
	 */
	type ChildRow = { description?: string; tags: string[] };

	const achievementStore = sectionRows({
		resource: 'work_experience_achievement',
		parentKey: 'work_experience_id',
		parentId: loaded.experience.id,
		profileId: loaded.profileId,
		initial: loaded.experience.work_experience_achievements,
		follow: () => data.experience.work_experience_achievements,
		toData: (a) => ({
			description: a.description ?? '',
			tags: Array.isArray(a.tags) ? (a.tags as string[]) : []
		}),
		blank: () => ({ description: '', tags: [] as string[] }),
		toBody: (v: ChildRow) => ({
			description: (v.description ?? '').trim(),
			tags: v.tags.length > 0 ? v.tags : null
		}),
		canCreate: (v: ChildRow) => (v.description ?? '').trim().length > 0
	});

	/** One store row as the list renders it. */
	function achievementItem(row: (typeof achievementStore.rows)[number]): AchievementItem {
		return {
			key: row.key,
			id: row.id ?? undefined,
			description: row.data.description ?? '',
			tags: row.data.tags.length > 0 ? row.data.tags : null
		};
	}

	function sameAchievement(a: AchievementItem, b: AchievementItem): boolean {
		const [at, bt] = [a.tags ?? [], b.tags ?? []];
		return (
			a.id === b.id &&
			a.description === b.description &&
			at.length === bt.length &&
			at.every((t, i) => t === bt[i])
		);
	}

	/**
	 * What `AchievementsList` renders, kept in step with the store by `key`.
	 *
	 * The component owns an array and reports changes by index; the store owns
	 * the saves and identifies rows by key. Neither is wrong and they cannot be
	 * merged without the component growing a second mode, so the array carries
	 * the key and this page is the one place that knows both.
	 */
	let editAchievements = $state<AchievementItem[]>(achievementStore.rows.map(achievementItem));

	/**
	 * The store is the row's source of truth; the list keeps a copy to render.
	 *
	 * Ids arrive late — a draft is created on its first save, and a translated
	 * achievement is looked up by id — and text can change under the list's
	 * feet: an Undo reverts the row through the store. Both flow store → list
	 * here. The list's own edits go the other way, through `changeAchievement`,
	 * before this runs and never differ from the store when it does, so a
	 * difference is always news.
	 */
	$effect(() => {
		const rows = new Map(achievementStore.rows.map((row) => [row.key, row]));
		let changed = false;
		const next = editAchievements.map((item) => {
			const row = item.key === undefined ? undefined : rows.get(item.key);
			if (!row) return item;
			const synced = achievementItem(row);
			if (sameAchievement(synced, item)) return item;
			changed = true;
			return synced;
		});
		if (changed) editAchievements = next;
	});

	function achievementRow(key: number | undefined) {
		return key === undefined ? undefined : achievementStore.rows.find((r) => r.key === key);
	}

	// Load version slugs for achievement and technology tags
	let versionSlugsLoaded = $state(false);
	$effect(() => {
		if (versionSlugsLoaded) return;
		versionSlugsLoaded = true;
		fetch('/api/profile-versions')
			.then((res) => (res.ok ? res.json() : []))
			.then((slugs: string[]) => {
				versionSlugs = slugs;
			})
			.catch(() => {});
	});

	function formatDate(date: Date | string | null): string {
		if (!date) return '';
		const d = typeof date === 'string' ? new Date(date) : date;
		return d.toISOString().split('T')[0];
	}

	type ExperienceBasics = {
		name: string;
		position: string;
		location: string;
		/** '' when not said; the select's empty option. */
		workMode: string;
		website: string;
		/** One line about the company, printed in italics under the role (complete profile, portfolio site). */
		description: string;
		headline: string;
		summary: string;
		startDate: string;
		endDate: string;
	};
	/** A loaded role as the form holds it. */
	function basicsOf(e: PageData['experience']): ExperienceBasics {
		return {
			name: e.name || '',
			position: e.position || '',
			location: e.location || '',
			workMode: e.work_mode || '',
			website: e.website || '',
			description: e.description || '',
			headline: e.headline || '',
			summary: e.summary || '',
			startDate: formatDate(e.start_date),
			endDate: formatDate(e.end_date)
		};
	}
	/** Form state as the API expects it. Both sides of the diff go through here. */
	function basicsBody(v: ExperienceBasics) {
		return {
			name: v.name,
			position: v.position,
			location: v.location,
			work_mode: v.workMode || null,
			website: v.website,
			description: v.description,
			headline: v.headline,
			summary: v.summary,
			start_date: v.startDate || null,
			end_date: v.endDate || null
		};
	}
	const basicsField = autoSaveField<ExperienceBasics>({
		armOnInteraction: true,
		initial: { ...loadedBasics },
		follow: () => basicsOf(data.experience),
		save: async (v, prev) => {
			const body = patchBody(basicsBody(v), basicsBody(prev));
			if (!body) return;

			const response = await fetch(`/api/work-experience/${experience.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ section: 'basic', ...body })
			});
			if (!response.ok) {
				const failed = await response.json().catch(() => ({}));
				throw new Error(failed.message || failed.error || `Save failed (${response.status})`);
			}
		},
		onSaved: (v) => {
			fieldHistory.saved('work_experience', experience.id);
			// The header above the tabs shows the company and position.
			void invalidate(roleDetailDep(experience.id));
			editName = v.name;
			editPosition = v.position;
			editLocation = v.location;
			editWorkMode = v.workMode;
			editWebsite = v.website;
			editDescription = v.description;
			editHeadline = v.headline;
			editSummary = v.summary;
			editStartDate = v.startDate;
			editEndDate = v.endDate;
		},
		equal: recordsEqual,
		debounceMs: 700
	});
	$effect(() =>
		basicsField.set({
			name: editName,
			position: editPosition,
			location: editLocation,
			workMode: editWorkMode,
			website: editWebsite,
			description: editDescription,
			headline: editHeadline,
			summary: editSummary,
			startDate: editStartDate,
			endDate: editEndDate
		})
	);

	let lastAddedAchievementIndex = $state<number | null>(null);
	let confirmingAchievement = $state<number | null>(null);
	let childError = $state<string | null>(null);

	function addAchievement() {
		const row = achievementStore.add();
		editAchievements = [...editAchievements, { key: row.key, description: '', tags: null }];
		lastAddedAchievementIndex = editAchievements.length - 1;
	}

	/** The popup edited an entry, as it is typed: write it through. */
	function changeAchievement(index: number, item: AchievementItem) {
		const row = achievementRow(item.key);
		if (row) {
			achievementStore.update(row, { description: item.description, tags: item.tags ?? [] });
		}
	}

	/** The popup's field blurred or the popup closed: push a pending save out now. */
	function flushAchievement(index: number) {
		achievementRow(editAchievements[index]?.key)?.field.flush();
	}

	/**
	 * Remove an achievement — for good, and after asking unless it is empty.
	 *
	 * There is no soft delete any more because there is no commit to stage it
	 * against. An achievement is a sentence the applicant wrote and nothing can
	 * retype it for them, so this asks; a row they added and never filled in has
	 * nothing to lose and goes straight away.
	 */
	function removeAchievement(index: number) {
		const item = editAchievements[index];
		if (!item?.description.trim()) {
			void dropAchievement(index);
			return;
		}
		confirmingAchievement = index;
	}

	async function dropAchievement(index: number) {
		const item = editAchievements[index];
		const row = achievementRow(item?.key);
		try {
			if (row) await achievementStore.remove(row);
			editAchievements = editAchievements.filter((_, i) => i !== index);
			if (lastAddedAchievementIndex === index) lastAddedAchievementIndex = null;
		} catch (e) {
			childError = e instanceof Error ? e.message : 'Could not delete that achievement';
		}
	}

	async function confirmRemoveAchievement() {
		const index = confirmingAchievement;
		confirmingAchievement = null;
		if (index !== null) await dropAchievement(index);
	}

	/**
	 * The list has already written the new order into `editAchievements`; this
	 * turns it into one reorder call, matching the array's entries back to their
	 * rows by key.
	 */
	async function saveAchievementsReorder() {
		lastAddedAchievementIndex = null;
		// The list runs its own spinner for the duration of this call, so the only
		// thing left to report is a failure.
		try {
			await achievementStore.reorder(
				editAchievements.map((item) => achievementRow(item.key)).filter((row) => row !== undefined)
			);
		} catch (e) {
			childError = e instanceof Error ? e.message : 'Could not save that order';
		}
	}

	// Plain labels sit in a row as tall as a translatable field's label row
	// (label plus language switch), so inputs side by side line up.
	const labelClass = 'mb-1 flex min-h-7 items-center text-sm font-medium text-[var(--dash-text)]';
	const inputClass =
		'w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none';
</script>

<div class="space-y-6" use:armOn={basicsField.arm}>
	<!-- Basic Info -->
	<Card padding="lg">
		<h2 class="mb-4 text-lg font-semibold text-[var(--dash-text)]">Basic Information</h2>

		<!-- The role first, then the company it was at. Fields that are
		     sentences (headline, summary, company description) take the full
		     width; the short ones share a row. -->
		<div class="grid grid-cols-1 gap-x-4 gap-y-5 md:grid-cols-2">
			<div class="group/field">
				<div class="flex items-center justify-between gap-2">
					<label for="edit-name" class={labelClass}>
						Company name<span class="text-[var(--dash-error)]">*</span>
					</label>
					<FieldHistory
						entity="work_experience"
						id={experience.id}
						field="name"
						label="Company name"
						onrestore={(v) => (editName = v)}
					/>
				</div>
				<input type="text" id="edit-name" bind:value={editName} required class={inputClass} />
			</div>

			<TranslatableField
				entity="work_experience"
				id={experience.id}
				history
				field="position"
				label="Position"
				required
				bind:value={editPosition}
			/>

			<div class="grid grid-cols-2 gap-4 md:col-span-2 md:grid-cols-3">
				<div>
					<label for="edit-start-date" class={labelClass}>Start date</label>
					<input
						type="date"
						id="edit-start-date"
						autocomplete="off"
						bind:value={editStartDate}
						class={inputClass}
					/>
				</div>
				<div>
					<label for="edit-end-date" class={labelClass}>End date</label>
					<input
						type="date"
						id="edit-end-date"
						autocomplete="off"
						bind:value={editEndDate}
						class={inputClass}
					/>
				</div>
				<!-- How the work was done, apart from where the company is: a
				     template that prints the place inside a sentence words the
				     arrangement itself (see $lib/work-mode.ts). -->
				<div class="col-span-2 md:col-span-1">
					<label for="edit-work-mode" class={labelClass}>Work mode</label>
					<select id="edit-work-mode" bind:value={editWorkMode} class={inputClass}>
						<option value="">Not said</option>
						{#each WORK_MODE_OPTIONS as option (option.value)}
							<option value={option.value}>{option.label}</option>
						{/each}
					</select>
				</div>
			</div>

			<div class="md:col-span-2">
				<TranslatableField
					entity="work_experience"
					id={experience.id}
					history
					field="headline"
					label="Headline"
					bind:value={editHeadline}
					placeholder="e.g. Led the development of a ticketing platform with 10,000+ monthly active users"
					hint="Optional one-line summary shown above your achievements on a resume."
				/>
			</div>

			<div class="md:col-span-2">
				<TranslatableField
					entity="work_experience"
					id={experience.id}
					history
					field="summary"
					label="Role summary"
					multiline
					rows={4}
					bind:value={editSummary}
				/>
			</div>
		</div>

		<h3
			class="mt-6 mb-3 border-t border-[var(--dash-border)] pt-5 text-sm font-semibold text-[var(--dash-text)]"
		>
			Company
		</h3>
		<div class="grid grid-cols-1 gap-x-4 gap-y-5 md:grid-cols-2">
			<TranslatableField
				entity="work_experience"
				id={experience.id}
				history
				field="location"
				label="Location"
				bind:value={editLocation}
				placeholder="e.g. Amsterdam, NL"
				hint="Where the company is"
			/>
			<div class="group/field">
				<div class="flex items-center justify-between gap-2">
					<label for="edit-website" class={labelClass}>Website</label>
					<FieldHistory
						entity="work_experience"
						id={experience.id}
						field="website"
						label="Website"
						onrestore={(v) => (editWebsite = v)}
					/>
				</div>
				<input
					type="url"
					id="edit-website"
					bind:value={editWebsite}
					placeholder="https://"
					class={inputClass}
				/>
			</div>
			<div class="md:col-span-2">
				<TranslatableField
					entity="work_experience"
					id={experience.id}
					history
					field="description"
					label="Company description"
					bind:value={editDescription}
					placeholder="e.g. Ticketing platform"
					hint="A few words about the company, printed under the role"
				/>
			</div>
		</div>
		<div class="mt-4 flex justify-end">
			<AutoSaveIndicator field={basicsField} />
		</div>
	</Card>

	<!-- Technologies. Keyed on the role, like the position wordings above: the
	     chips seed their store once, and a move to another role on this route
	     would otherwise leave the first role's chips under the second. -->
	<Card padding="lg">
		{#key experience.id}
			<TechnologyChips
				resource="work_experience_technology"
				parentKey="work_experience_id"
				parentId={experience.id}
				profileId={data.profileId}
				initial={experience.work_experience_technologies}
				{versionSlugs}
			/>
		{/key}
	</Card>

	<!-- Achievements -->
	<Card padding="lg">
		<div class="mb-4 flex items-center gap-3">
			<h2 class="text-lg font-semibold text-[var(--dash-text)]">Achievements</h2>
			<AutoSaveIndicator field={achievementStore.summary} idleLabel="Saves as you type" />
		</div>

		<AchievementsList
			bind:achievements={editAchievements}
			lastAddedIndex={lastAddedAchievementIndex}
			showTags={true}
			entity="work_experience_achievement"
			{versionSlugs}
			onAdd={addAchievement}
			onRemove={removeAchievement}
			onItemChange={changeAchievement}
			onItemBlur={flushAchievement}
			statusFor={(item) => achievementRow(item.key)?.field}
			onReorderSave={saveAchievementsReorder}
			onFocused={() => (lastAddedAchievementIndex = null)}
		/>
		{#if childError}
			<p class="mt-3 text-sm text-[var(--dash-error)]">{childError}</p>
		{/if}
	</Card>

	<DeleteEntry
		what="this work experience"
		consequence="Its achievements, technologies and projects go with it. This cannot be undone."
		onclick={() => (showDeleteConfirm = true)}
	/>
</div>

<ConfirmModal
	isOpen={confirmingAchievement !== null}
	title="Delete achievement"
	message={`Delete “${(confirmingAchievement !== null && editAchievements[confirmingAchievement]?.description) || ''}”? This cannot be undone.`}
	confirmLabel="Delete"
	onCancel={() => (confirmingAchievement = null)}
	onConfirm={confirmRemoveAchievement}
/>

<ConfirmModal
	isOpen={showDeleteConfirm}
	title="Delete Work Experience"
	message="Are you sure you want to permanently delete this work experience? Its achievements, technologies and projects will also be deleted. This action cannot be undone."
	confirmLabel="Delete"
	onCancel={() => (showDeleteConfirm = false)}
	onConfirm={() => {
		showDeleteConfirm = false;
		const form = document.createElement('form');
		form.method = 'POST';
		form.action = '/profile/work-experience?/delete';
		const input = document.createElement('input');
		input.type = 'hidden';
		input.name = 'id';
		input.value = String(experience.id);
		form.appendChild(input);
		document.body.appendChild(form);
		form.submit();
	}}
/>
