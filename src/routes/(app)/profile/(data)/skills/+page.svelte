<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { refreshAll } from '$app/navigation';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowsUpDown, faCode } from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../../components/SectionHeader.svelte';
	import SkillCategoriesEditor from '../../../components/SkillCategoriesEditor.svelte';
	import type {
		CategoryItem,
		CategoryValue
	} from '../../../components/SkillCategoriesEditor.svelte';
	import type { SkillItem, SkillValue } from '../../../components/SkillTagsEditor.svelte';
	import { hasFailedSaves, settleSaves } from '#lib/components/auto-save.svelte.ts';
	import { settled, writeRow } from './row-writes.ts';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let versionSlugs = $state<string[]>([]);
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

	function mapSkills(dbSkills: (typeof data.categories)[0]['tech_skills']): SkillItem[] {
		return dbSkills.map((s) => ({
			id: s.id,
			name: s.name || '',
			level: s.level || undefined,
			yearsExperience: s.years_experience ?? undefined,
			tags: Array.isArray(s.tags) ? (s.tags as string[]) : null
		}));
	}

	/**
	 * The editable copy of a load's categories.
	 *
	 * `$state` rather than a plain array, and that is the whole of what makes
	 * the editors below work. They write through the binding by mutating a row
	 * in place — `skills[i].tags = …` for the Show-on switches, `bind:value` for
	 * level and years, the tag chips — and a plain object graph accepts every
	 * one of those writes silently: the value changes, nothing re-renders, and
	 * the `$derived` that reads it stays on its first answer forever. The
	 * switches then never move, and because each click recomputes from that
	 * stale answer, toggling a second template discards the first.
	 *
	 * Proxying here rather than at each mutation site is deliberate: the two
	 * editors deep-mutate in a dozen places, and the other caller
	 * (profile/create's review step) already binds real `$state`. This is the
	 * one caller that did not.
	 */
	function mapCategories(cats: typeof data.categories): CategoryItem[] {
		const mapped = $state(
			cats.map((c) => ({
				id: c.id,
				name: c.name || '',
				tags: Array.isArray(c.tags) ? (c.tags as string[]) : null,
				note: c.note ?? '',
				skills: mapSkills(c.tech_skills)
			}))
		);
		return mapped;
	}

	// A writable $derived: the editor binds to this and writes through it, and a
	// fresh `data` (an invalidate after a save) re-derives it. Written as $state
	// plus an $effect that assigned it, which is the same intent with a worse
	// failure mode — the effect runs after the write it is meant to overwrite,
	// so a save landing at the same moment as an edit could put the stored value
	// back over the newer one.
	let mappedCategories = $derived(mapCategories(data.categories));

	/**
	 * Every write the editor makes through the binding, put back into `$state`.
	 *
	 * A write that mutates a row is covered by the proxy above. A write that
	 * assigns a whole new array is not: the derived takes the array as given,
	 * and a row the editor built itself stays a plain object. Adding a category
	 * is that write, and the editor then could not open the new row's name
	 * field, because its own `$state` held a proxy of the row that never
	 * compared equal to the row. Re-wrapping keeps the rows that already are
	 * proxies as they are and proxies only the new one.
	 */
	function adoptCategories(cats: CategoryItem[]) {
		const adopted = $state(cats);
		mappedCategories = adopted;
	}
	let canCategoryReorder = $state(false);
	let editorRef: SkillCategoriesEditor;

	async function postAction(action: string, data: Record<string, string>) {
		const formData = new FormData();
		for (const [key, value] of Object.entries(data)) {
			formData.append(key, value);
		}
		// The reload takes over the whole list, so what was typed goes first.
		await settleSaves(5000);
		if (hasFailedSaves()) {
			// It would also put the stored text over the one that was refused.
			actionError = 'A change on this page is not saved. Correct it or try it again first.';
			return false;
		}
		actionError = null;
		const res = await fetch(`?/${action}`, { method: 'POST', body: formData });
		// And what was typed while that went on.
		await settleSaves(5000);
		if (!hasFailedSaves()) await refreshAll();
		return res.ok;
	}

	/**
	 * Reorder is the one action the editor waits on: it keeps its Save button
	 * spinning until the write has landed and only then leaves reorder mode. The
	 * editor runs that spinner itself, so the only thing left to report here is
	 * a failure — and the reload has already put the stored order back.
	 */
	let orderError = $state<string | null>(null);
	/** Why the last click on the list did nothing. */
	let actionError = $state<string | null>(null);

	async function saveOrder(action: string, data: Record<string, string>) {
		orderError = null;
		try {
			if (!(await postAction(action, data))) throw new Error('Could not save that order');
		} catch (e) {
			orderError = e instanceof Error ? e.message : 'Could not save that order';
		}
	}

	const categoryBody = (value: CategoryValue) => ({
		name: value.name.trim(),
		note: value.note.trim() || null
	});

	function saveCategory(category: CategoryItem, value: CategoryValue, previous: CategoryValue) {
		return writeRow(category, {
			resource: 'skill_category',
			body: categoryBody(value),
			previous: categoryBody(previous),
			owner: { profile_id: data.profileId }
		});
	}

	const skillBody = (value: SkillValue) => ({
		name: value.name.trim(),
		level: value.level,
		years_experience: value.yearsExperience,
		tags: value.tags
	});

	function saveSkill(
		category: CategoryItem,
		skill: SkillItem,
		value: SkillValue,
		previous: SkillValue
	) {
		return writeRow(skill, {
			resource: 'skill',
			body: skillBody(value),
			previous: skillBody(previous),
			owner: { category_id: category.id },
			// An imported skill can hold a level that is not on the list.
			checkable: (field, old) =>
				field !== 'level' || old === null || data.levelOptions.some((o) => o.value === old)
		});
	}

	async function handleCategoryRemove(category: CategoryItem) {
		await settled(category);
		if (category.id) await postAction('deleteCategory', { id: String(category.id) });
	}

	function handleCategoryTags(category: CategoryItem) {
		if (!category.id) return;
		postAction('updateCategoryTags', {
			id: String(category.id),
			tags: JSON.stringify(category.tags || [])
		});
	}

	function handleCategoryClone(category: CategoryItem) {
		if (category.id) postAction('cloneCategory', { id: String(category.id) });
	}

	async function handleSkillRemove(category: CategoryItem, skill: SkillItem) {
		await settled(skill);
		if (skill.id) await postAction('deleteSkill', { id: String(skill.id) });
	}

	async function handleSkillReorder(category: CategoryItem, skills: SkillItem[]) {
		if (!category.id) return;
		// One just added gets its id from its first save.
		await settleSaves(5000);
		await saveOrder('reorderSkills', {
			categoryId: String(category.id),
			order: JSON.stringify(skills.map((s) => s.id).filter(Boolean))
		});
	}

	async function handleCategoryReorder(cats: CategoryItem[]) {
		await settleSaves(5000);
		await saveOrder('reorderCategories', {
			order: JSON.stringify(cats.map((c) => c.id).filter(Boolean))
		});
	}
</script>

<svelte:head>
	<title>Skills - Profile - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<SectionHeader title="Skills" icon={faCode}>
		{#snippet actions()}
			{#if canCategoryReorder}
				<button
					type="button"
					onclick={() => editorRef.startCategoryReorder()}
					class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-1.5 text-xs font-medium text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-text-secondary)]"
				>
					<FontAwesomeIcon icon={faArrowsUpDown} class="h-3 w-3" />
					Reorder
				</button>
			{/if}
		{/snippet}
	</SectionHeader>

	{#if actionError || orderError || form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{actionError ?? orderError ?? form?.error}</p>
		</div>
	{/if}

	<div class="space-y-4">
		<SkillCategoriesEditor
			bind:this={editorRef}
			bind:categories={() => mappedCategories, adoptCategories}
			bind:canCategoryReorder
			levelOptions={data.levelOptions}
			{versionSlugs}
			onsave={saveCategory}
			onremove={handleCategoryRemove}
			oncategorytags={handleCategoryTags}
			onclone={handleCategoryClone}
			onskillsave={saveSkill}
			onskillremove={handleSkillRemove}
			onskillreorder={handleSkillReorder}
			oncategoryreorder={handleCategoryReorder}
		/>
	</div>
</div>
