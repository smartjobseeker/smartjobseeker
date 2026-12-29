<script lang="ts">
	/**
	 * The second section: how the document holds up against this job. The host
	 * page must expose `includeInTailored`, `setItemState`, `addSkillWord` and
	 * `removeSkillWord`.
	 */
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faCheck,
		faCircleNotch,
		faEyeSlash,
		faListCheck,
		faMagnifyingGlass,
		faPlus
	} from '@fortawesome/free-solid-svg-icons';
	import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
	import Card from '../../../components/Card.svelte';
	import AddSkillWord from './AddSkillWord.svelte';
	import type { DocumentChecks } from './document-checks.svelte.ts';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';
	import SectionHeading from './SectionHeading.svelte';

	let {
		choice,
		checks,
		tailored,
		creditedNotNamed
	}: Pick<DocumentForJobData, 'tailored' | 'creditedNotNamed'> & {
		choice: DocumentChoice;
		checks: DocumentChecks;
	} = $props();

	const {
		docType,
		docLabel,
		nameOf,
		picking,
		versionSlug,
		recorded,
		recordedLabel,
		choseTailored,
		pickerBase
	} = $derived(choice);
	const {
		describing,
		activeIsTailored,
		hiddenSkills,
		hiddenEvidence,
		heldBackRoles,
		heldBackItems,
		carried,
		credited,
		creditedOpen,
		creditedAdded,
		creditedCarried,
		wordGroups,
		checkCount,
		liftTarget,
		lifting,
		lifted,
		liftError,
		lift
	} = $derived(checks);

	/** The document the checks describe, by name: the picker's while it is open. */
	let checkedLabel = $derived(
		picking
			? versionSlug
				? nameOf(versionSlug) || versionSlug
				: `your plain ${docLabel}`
			: recordedLabel
	);
</script>

<Card padding="lg">
	<SectionHeading
		icon={faListCheck}
		title="Check against the job"
		detail={describing ? `for ${checkedLabel}` : ''}
	/>
	{#if !describing && creditedNotNamed.length === 0}
		<p class="text-xs text-[var(--dash-text-secondary)]">
			Once you choose what you're sending, it's checked against this job here.
		</p>
	{:else if checkCount === 0 && lifted.length === 0 && creditedAdded.length === 0}
		<p class="text-xs text-[var(--dash-text-secondary)]">Nothing to flag.</p>
	{/if}
	<div class="space-y-3">
		<!-- Evidence, not vocabulary. The skills strip below answers "does this
     document say the words this job asks for"; this one answers "does it
     show the work". A missing keyword costs you a search hit, a missing
     bullet costs you the proof. The bar is comparative: only things
     ranking above half of what this document DOES show, so a sensible
     selection says nothing at all. -->
		{#if hiddenEvidence.length > 0}
			<div class="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
				<p class="flex items-start gap-2 text-xs text-[var(--dash-text)]">
					<FontAwesomeIcon icon={faEyeSlash} class="mt-0.5 h-3 w-3 shrink-0 text-amber-600" />
					<span>
						This {docLabel} leaves out
						{hiddenEvidence.length === 1 ? 'something' : `${hiddenEvidence.length} things`} that
						{hiddenEvidence.length === 1 ? 'speaks' : 'speak'} to this job more than half of what it does
						show.
					</span>
				</p>

				<ul class="mt-2 space-y-1.5">
					{#each hiddenEvidence as item (item.entityType + item.entityId)}
						<li
							class="flex items-start justify-between gap-2 rounded border border-[var(--dash-border)] bg-[var(--dash-card)] p-2"
						>
							<span class="min-w-0 flex-1 text-[11px] text-[var(--dash-text-secondary)]">
								{item.label.length > 110 ? item.label.slice(0, 110).trimEnd() + '…' : item.label}
							</span>
							{#if activeIsTailored}
								<form method="POST" action="?/includeInTailored" use:enhance={() => () => {}}>
									<input type="hidden" name="entity_type" value={item.entityType} />
									<input type="hidden" name="entity_id" value={item.entityId} />
									<button
										type="submit"
										title="Show this on the version tailored for this job"
										class="shrink-0 rounded border border-[var(--dash-border)] px-1.5 py-0.5 text-[10px] text-[var(--dash-text-secondary)] transition-colors hover:border-amber-500/50 hover:text-amber-700"
									>
										Put it back
									</button>
								</form>
							{/if}
						</li>
					{/each}
				</ul>

				{#if !activeIsTailored}
					<!-- No one-click fix here on purpose: this version's tags belong to
		     every job that uses it, so "put it back" would be a change to
		     all of them. Tailoring makes the exception job-local. -->
					<p class="mt-2 text-[10px] text-[var(--dash-text-secondary)]">
						Putting these back on <strong>{liftTarget}</strong> itself would change it for every job
						that uses it — a {docLabel} tailored for this one keeps the exception here.
					</p>
				{/if}
			</div>
		{/if}

		<!-- Credited by the match, absent from the document as a word. Distinct
     from the strip below, and shown whether or not a version has been
     picked: this one is not about which document you send — no version of
     a profile that never says "SQL" says it. The match counts it through
     MySQL and PostgreSQL, and a recruiter searching the file for the word
     finds nothing.

     The fix is a word on this job's version, not a profile skill. It used
     to be the other: every add was a second name for a skill the profile
     already held, since that is what the match credited it through, and it
     printed on every document by default. -->
		{#if credited.length > 0}
			<div class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] p-3">
				{#if creditedOpen.length > 0}
					<p class="flex items-start gap-2 text-xs text-[var(--dash-text)]">
						<FontAwesomeIcon icon={faMagnifyingGlass} class="mt-0.5 h-3 w-3 shrink-0 opacity-60" />
						<span>
							This job's match already credits you with
							{creditedOpen.length === 1 ? 'this' : 'these'}, through related skills you have — but
							your {docLabel} never lists {creditedOpen.length === 1 ? 'it' : 'them'} by name{creditedCarried.length ===
							0
								? ', so a keyword search of it finds nothing'
								: ''}.
						</span>
					</p>

					<div class="mt-2 flex flex-wrap gap-1.5">
						{#each creditedOpen as c (c.skill)}
							<AddSkillWord
								skill={c.skill}
								from={c.from}
								groups={wordGroups}
								suggested={c.categoryId}
								anchor={c.anchorSkillId}
								{docType}
								baseSlug={pickerBase}
							/>
						{/each}
					</div>

					{#if creditedCarried.length > 0}
						<p class="mt-2 text-[10px] text-[var(--dash-text-secondary)]">
							Already on the page inside another skill:
							{#each creditedCarried as c, i (c.skill)}<span>
									{i > 0 ? ', ' : ''}<strong>{c.skill}</strong> in “{c.carriedBy}”
								</span>{/each}. A keyword search finds
							{creditedCarried.length === 1 ? 'it' : 'them'} there; a reader may not.
						</p>
					{/if}
				{/if}

				{#if creditedAdded.length > 0}
					<div class="flex flex-wrap items-center gap-1.5 {creditedOpen.length > 0 ? 'mt-3' : ''}">
						<span class="text-[10px] text-[var(--dash-text-secondary)]">
							On this job's {docLabel} as words of their own:
						</span>
						{#each creditedAdded as c (c.skill)}
							{#if c.word}
								<AddSkillWord
									skill={c.word.name}
									from={c.from}
									groups={wordGroups}
									anchor={c.anchorSkillId}
									word={{
										id: c.word.id,
										categoryId: c.word.categoryId,
										beforeSkillId: c.word.beforeSkillId
									}}
									{docType}
									baseSlug={pickerBase}
								/>
							{/if}
						{/each}
					</div>
				{/if}

				{#if creditedOpen.length > 0}
					<p class="mt-2 text-[10px] text-[var(--dash-text-secondary)]">
						{#if tailored && !choseTailored}
							Adding one puts the word on <strong>{tailored.name}</strong>, the version tailored for
							this job, which you aren't sending right now.
						{:else if tailored}
							Adding one puts the word on this job's version only.
						{:else}
							Adding one makes a version of {recorded ? recordedLabel : `your ${docLabel}`} just for this
							job, with the word on it.
						{/if}
						Your profile and your other documents stay as they are.
					</p>
				{/if}
			</div>
		{/if}

		<!-- Required skills the applicant has but this document won't print.
     Profile-only skills are invisible by design and are stripped from the
     AI snapshot too, so a generated letter won't raise them either — when
     the job *requires* one, that silence is the wrong default. -->
		{#if hiddenSkills.length > 0}
			<div class="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
				<p class="flex items-start gap-2 text-xs text-[var(--dash-text)]">
					<FontAwesomeIcon icon={faEyeSlash} class="mt-0.5 h-3 w-3 shrink-0 text-amber-600" />
					<span>
						This job requires {hiddenSkills.length === 1
							? 'a skill'
							: `${hiddenSkills.length} skills`} you have, but
						{hiddenSkills.length === 1 ? 'it' : 'they'} won't appear on the {docLabel} you're sending.
					</span>
				</p>

				<div class="mt-2 flex flex-wrap gap-1.5">
					{#each hiddenSkills as skill (skill.id)}
						{#if skill.liftable && activeIsTailored}
							<!-- On the tailored version, say it the way the generator says it:
				     an override row, keyed by the version's id. The tag route below
				     edits the SKILL, so it survives the version it was meant for and
				     names that version by slug — which "Keep as a general version"
				     renames. Same visible result here, a job-local decision that
				     travels with the version. -->
							<form
								method="POST"
								action="?/includeInTailored"
								use:enhance={() =>
									async ({ update }) => {
										await update();
										checks.lifted = [...checks.lifted, skill.id];
									}}
							>
								<input type="hidden" name="entity_type" value={OVERRIDE_ENTITIES.skill} />
								<input type="hidden" name="entity_id" value={skill.id} />
								<button
									type="submit"
									title="Show {skill.name} on this job's version"
									class="inline-flex items-center gap-1 rounded border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:border-amber-500/50 hover:text-amber-700"
								>
									<FontAwesomeIcon icon={faPlus} class="h-2.5 w-2.5" />
									{skill.name}
								</button>
							</form>
						{:else if skill.liftable}
							<button
								type="button"
								onclick={() => lift(skill)}
								disabled={lifting !== null}
								title="Add {skill.name} to {liftTarget}"
								class="inline-flex items-center gap-1 rounded border border-[var(--dash-border)] bg-[var(--dash-card)] px-2 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:border-amber-500/50 hover:text-amber-700 disabled:opacity-70"
							>
								{#if lifting === skill.id}
									<FontAwesomeIcon icon={faCircleNotch} spin class="h-2.5 w-2.5" />
								{:else}
									<FontAwesomeIcon icon={faPlus} class="h-2.5 w-2.5" />
								{/if}
								{skill.name}
							</button>
						{:else}
							<!-- Something other than the profile-only pair holds it back (a
				     hidden category, or a "CV only" tag on a resume), so the
				     one-click lift wouldn't reveal it — don't pretend. -->
							<span
								title="Held back by another rule — edit it in your profile skills"
								class="inline-flex items-center gap-1 rounded border border-dashed border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-xs text-[var(--dash-text-secondary)]"
							>
								{skill.name}
							</span>
						{/if}
					{/each}
				</div>

				<!-- The case against adding them, where there is one. A keyword search
	     for "SQL" already hits "SQL optimization" — so this is a judgement
	     about human readers, and the applicant is better placed to make it
	     than a substring rule is. Stated, not acted on. -->
				{#if carried.length > 0}
					<p class="mt-2 text-[10px] text-[var(--dash-text-secondary)]">
						Already on the page inside another skill:
						{#each carried as skill, i (skill.id)}<span>
								{i > 0 ? ', ' : ''}<strong>{skill.name}</strong> in “{skill.carriedBy}”
							</span>{/each}. A keyword search finds
						{carried.length === 1 ? 'it' : 'them'} there; a reader may not.
					</p>
				{/if}

				<p class="mt-2 text-[10px] text-[var(--dash-text-secondary)]">
					{#if activeIsTailored}
						Adding shows the skill on this job's version only — your other documents are untouched.
					{:else}
						Adding puts the skill on <strong>{liftTarget}</strong>.
					{/if}
					Skills you can't add here are held back by another rule — change them in
					<a href={resolve('/(app)/profile/(data)/skills')} class="dash-link">your skills</a>.
				</p>

				{#if liftError}
					<p class="mt-1 text-[10px] text-[var(--dash-error)]">{liftError}</p>
				{/if}
			</div>
		{:else if lifted.length > 0}
			<p class="flex items-center gap-2 text-xs text-[var(--dash-success)]">
				<FontAwesomeIcon icon={faCheck} class="h-3 w-3" />
				Every skill this job requires now appears on the document you're sending.
			</p>
		{/if}

		<!-- Last, and in the card's own colours rather than amber. The two above
     are failures of the document being sent — a required skill it hides,
     proof it leaves out. This is not: it is the applicant's own decision
     about which era their resume covers, reported back because tailoring
     cannot reach past it. Amber said "something is wrong here" about a
     choice that is usually right, and it said it above the strips that
     genuinely are wrong. -->
		{#if heldBackRoles.length > 0}
			<div class="rounded-lg border border-[var(--dash-border)] p-3">
				<p class="flex items-start gap-2 text-xs text-[var(--dash-text-secondary)]">
					<FontAwesomeIcon
						icon={faEyeSlash}
						class="mt-0.5 h-3 w-3 shrink-0 text-[var(--dash-text-secondary)]"
					/>
					<span>
						{heldBackRoles.length === 1 ? 'A role' : `${heldBackRoles.length} roles`} you keep off this
						{docLabel}
						{heldBackRoles.length === 1 ? 'holds' : 'hold'}
						{heldBackItems === 1 ? 'a bullet' : `${heldBackItems} bullets`} this job asks about. Tailoring
						cannot reach {heldBackRoles.length === 1 ? 'it' : 'them'}: everything under a role the
						document leaves out stays out with it.
					</span>
				</p>

				<ul class="mt-2 space-y-1.5">
					{#each heldBackRoles as role (role.entityType + role.entityId)}
						<li
							class="flex items-start justify-between gap-2 rounded border border-[var(--dash-border)] bg-[var(--dash-card)] p-2"
						>
							<span class="min-w-0 flex-1 text-[11px] text-[var(--dash-text-secondary)]">
								<strong class="font-medium text-[var(--dash-text)]">{role.label}</strong>
								— {role.count === 1 ? '1 bullet' : `${role.count} bullets`} for this job,
								{role.reason === 'profile'
									? 'kept off all your documents'
									: `kept for your ${docType === 'cv' ? 'resume' : 'CV'} only`}
							</span>
							<form method="POST" action="?/setItemState" use:enhance={() => () => {}}>
								<input type="hidden" name="entity_type" value={role.entityType} />
								<input type="hidden" name="entity_id" value={role.entityId} />
								<input type="hidden" name="doc_type" value={docType} />
								<input type="hidden" name="base_slug" value={pickerBase} />
								<input type="hidden" name="on" value="1" />
								<button
									type="submit"
									title="Show this role on the version tailored for this job"
									class="shrink-0 rounded border border-[var(--dash-border)] px-1.5 py-0.5 text-[10px] text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-primary)] hover:text-[var(--dash-primary)]"
								>
									Put this role on
								</button>
							</form>
						</li>
					{/each}
				</ul>

				<p class="mt-2 text-[10px] text-[var(--dash-text-secondary)]">
					This changes {activeIsTailored
						? 'the version built for this job'
						: "this job's own version"} only — your {docLabel} keeps {heldBackRoles.length === 1
						? 'it'
						: 'them'} off everywhere else.
				</p>
			</div>
		{/if}
	</div>
</Card>
