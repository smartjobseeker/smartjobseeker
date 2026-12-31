<script lang="ts">
	/**
	 * How many changes the review found, per section.
	 */
	import type { ResumeDataDiff } from '#lib/resume-diff.ts';

	let { stats }: { stats: ResumeDataDiff['stats'] } = $props();
</script>

<div class="grid grid-cols-4 gap-2 rounded-lg bg-[var(--dash-bg)] p-3 sm:p-4 md:grid-cols-8">
	<div class="text-center">
		<div
			class="text-lg font-semibold sm:text-xl {stats.basicsChanged > 0
				? 'text-[var(--dash-warning)]'
				: 'text-[var(--dash-text-muted)]'}"
		>
			{stats.basicsChanged}
		</div>
		<div class="text-[10px] text-[var(--dash-text-muted)] sm:text-xs">Basics</div>
	</div>
	<div class="text-center">
		<div
			class="text-lg font-semibold sm:text-xl {stats.workAdded + stats.workModified > 0
				? 'text-[var(--dash-primary)]'
				: 'text-[var(--dash-text-muted)]'}"
		>
			{stats.workAdded + stats.workModified + stats.workRemoved}
		</div>
		<div class="text-[10px] text-[var(--dash-text-muted)] sm:text-xs">Work</div>
	</div>
	<div class="text-center">
		<div
			class="text-lg font-semibold sm:text-xl {stats.educationAdded + stats.educationModified > 0
				? 'text-[var(--dash-primary)]'
				: 'text-[var(--dash-text-muted)]'}"
		>
			{stats.educationAdded + stats.educationModified + stats.educationRemoved}
		</div>
		<div class="text-[10px] text-[var(--dash-text-muted)] sm:text-xs">Education</div>
	</div>
	<div class="text-center">
		<div
			class="text-lg font-semibold sm:text-xl {stats.skillsAdded + stats.skillsModified > 0
				? 'text-[var(--dash-primary)]'
				: 'text-[var(--dash-text-muted)]'}"
		>
			{stats.skillsAdded + stats.skillsModified + stats.skillsRemoved}
		</div>
		<div class="text-[10px] text-[var(--dash-text-muted)] sm:text-xs">Skills</div>
	</div>
	<div class="text-center">
		<div
			class="text-lg font-semibold sm:text-xl {stats.languagesAdded + stats.languagesModified > 0
				? 'text-[var(--dash-primary)]'
				: 'text-[var(--dash-text-muted)]'}"
		>
			{stats.languagesAdded + stats.languagesModified + stats.languagesRemoved}
		</div>
		<div class="text-[10px] text-[var(--dash-text-muted)] sm:text-xs">Languages</div>
	</div>
	<div class="text-center">
		<div
			class="text-lg font-semibold sm:text-xl {stats.projectsAdded + stats.projectsModified > 0
				? 'text-[var(--dash-primary)]'
				: 'text-[var(--dash-text-muted)]'}"
		>
			{stats.projectsAdded + stats.projectsModified + stats.projectsRemoved}
		</div>
		<div class="text-[10px] text-[var(--dash-text-muted)] sm:text-xs">Projects</div>
	</div>
	<div class="text-center">
		<div
			class="text-lg font-semibold sm:text-xl {stats.certificatesAdded +
				stats.certificatesModified >
			0
				? 'text-[var(--dash-primary)]'
				: 'text-[var(--dash-text-muted)]'}"
		>
			{stats.certificatesAdded + stats.certificatesModified + stats.certificatesRemoved}
		</div>
		<div class="text-[10px] text-[var(--dash-text-muted)] sm:text-xs">Certs</div>
	</div>
	<div class="text-center">
		<div
			class="text-lg font-semibold sm:text-xl {stats.referencesAdded + stats.referencesModified > 0
				? 'text-[var(--dash-primary)]'
				: 'text-[var(--dash-text-muted)]'}"
		>
			{stats.referencesAdded + stats.referencesModified + stats.referencesRemoved}
		</div>
		<div class="text-[10px] text-[var(--dash-text-muted)] sm:text-xs">References</div>
	</div>
</div>
