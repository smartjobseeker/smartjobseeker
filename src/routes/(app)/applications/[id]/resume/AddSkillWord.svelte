<script lang="ts">
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faCircleNotch, faPlus } from '@fortawesome/free-solid-svg-icons';
	import { clickOutside, keepInView } from '#lib/actions/popover.ts';
	import type { DocType } from '#lib/utils/profile-doc-url.ts';

	/**
	 * A word this job asks for that they have under another name, and the way to
	 * put it on this job's document. Once there it is a chip among its group's
	 * skills, taken off where it stands (ItemPicker).
	 *
	 * It used to add a skill to the profile. The match had credited the word
	 * through something the profile already holds, so every one of those was a
	 * second name for an existing skill, and "show on CV" by default printed the
	 * job's vocabulary on every resume sent afterwards. The word belongs to the
	 * job, so it now goes on the version tailored for it and nowhere else (see
	 * server/profile/skill-words.ts).
	 *
	 * The group and the position are asked, not assumed, but they open on the
	 * answer: right after the skill the match credited it through, where there is
	 * one. Appending was the first version, and it put "Monitoring" at the far
	 * end of a group that holds Sentry.
	 *
	 * The host page must expose `addSkillWord`.
	 */
	let {
		skill,
		from = null,
		groups,
		suggested = null,
		anchor = null,
		carriedBy = null,
		docType,
		baseSlug
	}: {
		/** The word, spelled the way the job spells it. */
		skill: string;
		/** The applicant's own skill the match credited it through, if it named one. */
		from?: string | null;
		/** The skill groups it could print in on this document, with the skills each prints. */
		groups: { id: number; name: string; skills: { id: number; name: string }[] }[];
		/** Where it would go by default. Ignored unless it is one of `groups`. */
		suggested?: number | null;
		/** The skill it relates to, which it opens placed right after. */
		anchor?: number | null;
		/** A skill already on the document whose name contains the word. */
		carriedBy?: string | null;
		docType: DocType;
		/** What to build on, if this add is what creates the tailored version. */
		baseSlug: string;
	} = $props();

	const uid = $props.id();
	let docLabel = $derived(docType === 'cv' ? 'CV' : 'resume');

	let open = $state(false);
	let saving = $state(false);
	let error = $state<string | null>(null);
	let categoryId = $state('');
	/** The skill it goes in front of, as an option value; '' is the end. */
	let beforeId = $state('');

	let skillsIn = (id: string) => groups.find((g) => String(g.id) === id)?.skills ?? [];

	/**
	 * Every place in the group, each named by what it follows. Stored as the
	 * skill it precedes, so the start of the group is "before the first" and the
	 * end is no skill at all; "after the last" is the end, so it is not listed
	 * twice.
	 */
	let positions = $derived.by(() => {
		const skills = skillsIn(categoryId);
		if (skills.length === 0) return [{ value: '', label: 'At the end' }];
		return [
			{ value: String(skills[0].id), label: 'At the start' },
			...skills
				.slice(0, -1)
				.map((s, i) => ({ value: String(skills[i + 1].id), label: `After ${s.name}` })),
			{ value: '', label: 'At the end' }
		];
	});

	/** Right after the skill it relates to, when that skill is in this group. */
	function placeIn(id: string): string {
		const skills = skillsIn(id);
		const at = skills.findIndex((s) => s.id === anchor);
		return at === -1 ? '' : String(skills[at + 1]?.id ?? '');
	}

	function toggle() {
		open = !open;
		if (!open) return;
		error = null;
		const home = groups.find((g) => g.skills.some((s) => s.id === anchor))?.id;
		const start = home ?? suggested;
		categoryId = String(groups.find((g) => g.id === start)?.id ?? groups[0]?.id ?? '');
		beforeId = placeIn(categoryId);
	}

	/** Why it is offered, as far as anything is known about it. */
	let credit = $derived(
		[from ? `You have it as ${from}.` : '', carriedBy ? `“${carriedBy}” already contains it.` : '']
			.filter(Boolean)
			.join(' ')
	);
</script>

<span class="relative inline-block">
	<button
		type="button"
		onclick={toggle}
		aria-expanded={open}
		aria-label="Add {skill}"
		title={credit || `Add ${skill} to this job's ${docLabel}`}
		class="inline-flex cursor-pointer items-center gap-1 rounded border border-dashed border-[var(--dash-border)] px-1.5 py-0.5 text-[10px] text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-primary)]/60 hover:text-[var(--dash-primary)]"
	>
		<FontAwesomeIcon icon={faPlus} class="h-2 w-2" />
		{skill}
	</button>

	{#if open}
		<!-- Mobile backdrop -->
		<div class="fixed inset-0 z-40 bg-black/30 sm:hidden"></div>
		<form
			method="POST"
			action="?/addSkillWord"
			use:clickOutside={() => (open = false)}
			use:keepInView
			use:enhance={() => {
				saving = true;
				error = null;
				return async ({ result, update }) => {
					saving = false;
					if (result.type === 'failure') {
						error =
							(result.data as { error?: string } | undefined)?.error ?? "Couldn't save the word.";
						return;
					}
					open = false;
					await update({ reset: false });
				};
			}}
			class="absolute top-full left-0 z-50 mt-1 w-64 space-y-2 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-3 text-left shadow-lg"
		>
			<input type="hidden" name="name" value={skill} />
			<input type="hidden" name="doc_type" value={docType} />
			<input type="hidden" name="base_slug" value={baseSlug} />

			<p class="text-sm font-medium text-[var(--dash-text)]">
				Add “{skill}” to this job's {docLabel}
			</p>
			{#if credit}
				<p class="text-[10px] leading-snug text-[var(--dash-text-muted)]">{credit}</p>
			{/if}

			{#if groups.length > 0}
				<div>
					<label
						for="word-group-{uid}"
						class="mb-1 block text-[10px] tracking-wide text-[var(--dash-text-muted)] uppercase"
					>
						Skill group
					</label>
					<select
						id="word-group-{uid}"
						name="category_id"
						bind:value={categoryId}
						onchange={() => (beforeId = placeIn(categoryId))}
						class="w-full cursor-pointer rounded border border-[var(--dash-border)] bg-transparent px-2 py-1.5 text-sm text-[var(--dash-text)] focus:ring-1 focus:ring-[var(--dash-primary)] focus:outline-none"
					>
						{#each groups as group (group.id)}
							<option value={String(group.id)}>{group.name}</option>
						{/each}
					</select>
				</div>
				<div>
					<label
						for="word-position-{uid}"
						class="mb-1 block text-[10px] tracking-wide text-[var(--dash-text-muted)] uppercase"
					>
						Position
					</label>
					<select
						id="word-position-{uid}"
						name="before_skill_id"
						bind:value={beforeId}
						class="w-full cursor-pointer rounded border border-[var(--dash-border)] bg-transparent px-2 py-1.5 text-sm text-[var(--dash-text)] focus:ring-1 focus:ring-[var(--dash-primary)] focus:outline-none"
					>
						{#each positions as position (position.value)}
							<option value={position.value}>{position.label}</option>
						{/each}
					</select>
				</div>
			{:else}
				<p class="text-[10px] text-[var(--dash-error)]">
					This {docLabel} prints no skill group to put it in.
				</p>
			{/if}

			{#if error}
				<p class="text-[10px] text-[var(--dash-error)]">{error}</p>
			{/if}

			<div class="flex items-center justify-end gap-1.5 pt-1">
				<button
					type="button"
					onclick={() => (open = false)}
					class="cursor-pointer rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-1.5 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-text)]"
				>
					Cancel
				</button>
				<button
					type="submit"
					disabled={saving || groups.length === 0}
					class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-600 transition-colors hover:bg-emerald-500/20 disabled:opacity-70"
				>
					{#if saving}
						<FontAwesomeIcon icon={faCircleNotch} spin class="h-3 w-3" />
					{/if}
					Add
				</button>
			</div>
		</form>
	{/if}
</span>
