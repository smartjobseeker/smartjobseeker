<script lang="ts">
	/**
	 * The differences themselves, a card per section of the profile. The ticks are
	 * set on `diff` itself.
	 */
	import {
		faUser,
		faBriefcase,
		faCertificate,
		faGraduationCap,
		faCode,
		faGlobe,
		faLightbulb,
		faQuoteLeft
	} from '@fortawesome/free-solid-svg-icons';
	import type { ResumeData } from '#lib/server/resume/types.ts';
	import type { ResumeDataDiff } from '#lib/resume-diff.ts';
	import DiffSectionCard from './DiffSectionCard.svelte';
	import DiffFieldRow from './DiffFieldRow.svelte';
	import DiffItemRow from './DiffItemRow.svelte';

	interface Props {
		diff: ResumeDataDiff;
		incomingData: ResumeData;
		/** Whether the document held only a section or two, such as a list of references. */
		isPartial: boolean;
		showUnchanged: boolean;
	}

	let { diff = $bindable(), incomingData, isPartial, showUnchanged }: Props = $props();

	const basicsChangedCount = $derived(diff.basics.filter((d) => d.changed).length);

	// For partial documents, always show sections that were parsed (even if
	// all items match). This confirms to the user "your references were found"
	// even when the profile already has them.
	// For partial documents, show parsed sections even if all items match the
	// current profile. This confirms to the user that the data was detected.
	const partialWork = $derived(isPartial && (incomingData.work?.length ?? 0) > 0);
	const partialEducation = $derived(isPartial && (incomingData.education?.length ?? 0) > 0);
	const partialSkills = $derived(isPartial && (incomingData.skills?.length ?? 0) > 0);
	const partialLanguages = $derived(isPartial && (incomingData.languages?.length ?? 0) > 0);
	const partialProjects = $derived(isPartial && (incomingData.projects?.length ?? 0) > 0);
	const partialCertificates = $derived(isPartial && (incomingData.certificates?.length ?? 0) > 0);
	const partialReferences = $derived(isPartial && (incomingData.references?.length ?? 0) > 0);

	const showWork = $derived(
		diff.work.some((d) => d.type !== 'unchanged') || showUnchanged || partialWork
	);
	const showEducation = $derived(
		diff.education.some((d) => d.type !== 'unchanged') || showUnchanged || partialEducation
	);
	const showSkills = $derived(
		diff.skills.some((d) => d.type !== 'unchanged') || showUnchanged || partialSkills
	);
	const showLanguages = $derived(
		diff.languages.some((d) => d.type !== 'unchanged') || showUnchanged || partialLanguages
	);
	const showProjects = $derived(
		diff.projects.some((d) => d.type !== 'unchanged') || showUnchanged || partialProjects
	);
	const showCertificates = $derived(
		diff.certificates.some((d) => d.type !== 'unchanged') || showUnchanged || partialCertificates
	);
	const showReferences = $derived(
		diff.references.some((d) => d.type !== 'unchanged') || showUnchanged || partialReferences
	);
</script>

<!-- Basics section -->
{#if basicsChangedCount > 0 || showUnchanged}
	<DiffSectionCard
		title="Basic Information"
		icon={faUser}
		count="{basicsChangedCount} changed"
		defaultExpanded={basicsChangedCount > 0}
	>
		<div class="space-y-1 p-3 sm:p-4">
			{#each diff.basics, i (i)}
				<DiffFieldRow bind:diff={diff.basics[i]} {showUnchanged} />
			{/each}
		</div>
	</DiffSectionCard>
{/if}

<!-- Work section -->
{#if showWork}
	<DiffSectionCard
		title="Work Experience"
		icon={faBriefcase}
		badge={{
			added: diff.stats.workAdded,
			modified: diff.stats.workModified,
			removed: diff.stats.workRemoved
		}}
		defaultExpanded={diff.work.some((d) => d.type !== 'unchanged') || partialWork}
	>
		<div class="divide-y divide-[var(--dash-border)]">
			{#each diff.work, i (i)}
				{@const item = diff.work[i]}
				<DiffItemRow
					type={item.type}
					title={item.type === 'removed'
						? `${item.current?.position || 'Position'} at ${item.current?.name || 'Company'}`
						: `${item.incoming?.position || 'Position'} at ${item.incoming?.name || 'Company'}`}
					subtitle={item.type === 'modified'
						? `${item.current?.startDate || '?'} – ${item.current?.endDate || 'Present'}`
						: item.type === 'added'
							? `${item.incoming?.startDate || '?'} – ${item.incoming?.endDate || 'Present'}`
							: item.type === 'unchanged'
								? `${item.current?.startDate || '?'} – ${item.current?.endDate || 'Present'}`
								: undefined}
					bind:enabled={diff.work[i].enabled}
					fieldDiffs={item.fieldDiffs}
					nestedDiffs={item.nestedDiffs}
					showUnchanged={showUnchanged || partialWork}
				/>
			{/each}
		</div>
	</DiffSectionCard>
{/if}

<!-- Education section -->
{#if showEducation}
	<DiffSectionCard
		title="Education"
		icon={faGraduationCap}
		badge={{
			added: diff.stats.educationAdded,
			modified: diff.stats.educationModified,
			removed: diff.stats.educationRemoved
		}}
		defaultExpanded={diff.education.some((d) => d.type !== 'unchanged') || partialEducation}
	>
		<div class="divide-y divide-[var(--dash-border)]">
			{#each diff.education, i (i)}
				{@const item = diff.education[i]}
				<DiffItemRow
					type={item.type}
					title={item.type === 'removed'
						? item.current?.institution || 'Institution'
						: item.incoming?.institution || item.current?.institution || 'Institution'}
					subtitle={item.type === 'removed'
						? item.current?.area
						: item.incoming?.area || item.current?.area}
					bind:enabled={diff.education[i].enabled}
					fieldDiffs={item.fieldDiffs}
					showUnchanged={showUnchanged || partialEducation}
				/>
			{/each}
		</div>
	</DiffSectionCard>
{/if}

<!-- Skills section -->
{#if showSkills}
	<DiffSectionCard
		title="Skills"
		icon={faCode}
		badge={{
			added: diff.stats.skillsAdded,
			modified: diff.stats.skillsModified,
			removed: diff.stats.skillsRemoved
		}}
		defaultExpanded={diff.skills.some((d) => d.type !== 'unchanged') || partialSkills}
	>
		<div class="divide-y divide-[var(--dash-border)]">
			{#each diff.skills, i (i)}
				{@const cat = diff.skills[i]}
				<DiffItemRow
					type={cat.type}
					title={cat.type === 'removed'
						? cat.current?.name || 'Category'
						: cat.incoming?.name || cat.current?.name || 'Category'}
					subtitle={cat.type === 'modified' && cat.skillDiffs
						? `${cat.skillDiffs.filter((s) => s.type === 'added').length} new, ${cat.skillDiffs.filter((s) => s.type === 'modified').length} modified, ${cat.skillDiffs.filter((s) => s.type === 'removed').length} removed skills`
						: cat.type === 'added' && cat.incoming
							? `${cat.incoming.skills.length} skills`
							: undefined}
					bind:enabled={diff.skills[i].enabled}
					fieldDiffs={cat.fieldDiffs}
					showUnchanged={showUnchanged || partialSkills}
				/>
			{/each}
		</div>
	</DiffSectionCard>
{/if}

<!-- Languages section -->
{#if showLanguages}
	<DiffSectionCard
		title="Languages"
		icon={faGlobe}
		badge={{
			added: diff.stats.languagesAdded,
			modified: diff.stats.languagesModified,
			removed: diff.stats.languagesRemoved
		}}
		defaultExpanded={diff.languages.some((d) => d.type !== 'unchanged') || partialLanguages}
	>
		<div class="divide-y divide-[var(--dash-border)]">
			{#each diff.languages, i (i)}
				{@const item = diff.languages[i]}
				<DiffItemRow
					type={item.type}
					title={item.type === 'removed'
						? item.current?.name || 'Language'
						: item.incoming?.name || item.current?.name || 'Language'}
					subtitle={item.type === 'removed'
						? item.current?.proficiency
						: item.incoming?.proficiency || item.current?.proficiency}
					bind:enabled={diff.languages[i].enabled}
					fieldDiffs={item.fieldDiffs}
					showUnchanged={showUnchanged || partialLanguages}
				/>
			{/each}
		</div>
	</DiffSectionCard>
{/if}

<!-- Projects section -->
{#if showProjects}
	<DiffSectionCard
		title="Side Projects"
		icon={faLightbulb}
		badge={{
			added: diff.stats.projectsAdded,
			modified: diff.stats.projectsModified,
			removed: diff.stats.projectsRemoved
		}}
		defaultExpanded={diff.projects.some((d) => d.type !== 'unchanged') || partialProjects}
	>
		<div class="divide-y divide-[var(--dash-border)]">
			{#each diff.projects, i (i)}
				{@const item = diff.projects[i]}
				<DiffItemRow
					type={item.type}
					title={item.type === 'removed'
						? item.current?.name || 'Project'
						: item.incoming?.name || item.current?.name || 'Project'}
					subtitle={item.type === 'removed'
						? item.current?.url
						: item.incoming?.url || item.current?.url}
					bind:enabled={diff.projects[i].enabled}
					fieldDiffs={item.fieldDiffs}
					nestedDiffs={item.nestedDiffs}
					showUnchanged={showUnchanged || partialProjects}
				/>
			{/each}
		</div>
	</DiffSectionCard>
{/if}

<!-- Certificates section -->
{#if showCertificates}
	<DiffSectionCard
		title="Certificates"
		icon={faCertificate}
		badge={{
			added: diff.stats.certificatesAdded,
			modified: diff.stats.certificatesModified,
			removed: diff.stats.certificatesRemoved
		}}
		defaultExpanded={diff.certificates.some((d) => d.type !== 'unchanged') || partialCertificates}
	>
		<div class="divide-y divide-[var(--dash-border)]">
			{#each diff.certificates, i (i)}
				{@const item = diff.certificates[i]}
				<DiffItemRow
					type={item.type}
					title={item.type === 'removed'
						? item.current?.name || 'Certificate'
						: item.incoming?.name || item.current?.name || 'Certificate'}
					subtitle={item.type === 'removed'
						? item.current?.issuer
						: item.incoming?.issuer || item.current?.issuer}
					bind:enabled={diff.certificates[i].enabled}
					fieldDiffs={item.fieldDiffs}
					nestedDiffs={item.nestedDiffs}
					showUnchanged={showUnchanged || partialCertificates}
				/>
			{/each}
		</div>
	</DiffSectionCard>
{/if}

<!-- References section -->
{#if showReferences}
	<DiffSectionCard
		title="References"
		icon={faQuoteLeft}
		badge={{
			added: diff.stats.referencesAdded,
			modified: diff.stats.referencesModified,
			removed: diff.stats.referencesRemoved
		}}
		defaultExpanded={diff.references.some((d) => d.type !== 'unchanged') || partialReferences}
	>
		<div class="divide-y divide-[var(--dash-border)]">
			{#each diff.references, i (i)}
				{@const item = diff.references[i]}
				<DiffItemRow
					type={item.type}
					title={item.type === 'removed'
						? item.current?.author || 'Author'
						: item.incoming?.author || item.current?.author || 'Author'}
					subtitle={item.type === 'removed'
						? item.current?.authorPosition
						: item.incoming?.authorPosition || item.current?.authorPosition}
					bind:enabled={diff.references[i].enabled}
					fieldDiffs={item.fieldDiffs}
					showUnchanged={showUnchanged || partialReferences}
				/>
			{/each}
		</div>
	</DiffSectionCard>
{/if}
