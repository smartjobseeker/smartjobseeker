<script lang="ts">
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowLeft, faGraduationCap } from '@fortawesome/free-solid-svg-icons';
	import MediaUpload from '#lib/components/MediaUpload.svelte';
	import { autoSaveField, patchBody, recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import FieldHistory from '#lib/components/FieldHistory.svelte';
	import { fieldHistory } from '#lib/stores/field-history.svelte.ts';
	import TranslatableField from '#lib/components/TranslatableField.svelte';
	import VersionTags from '#lib/components/VersionTags.svelte';
	import ConfirmModal from '../../../components/ConfirmModal.svelte';
	import DeleteEntry from '../../../components/DeleteEntry.svelte';
	import Card from '../../../../components/Card.svelte';
	import { eqfOfStudyType } from '#lib/job-requirements.ts';

	let { data }: { data: PageData } = $props();

	// Everything below that starts from `data` does so once, at mount: the
	// fields and their auto-save baseline are the page's own from then on. The
	// one thing that changes an entry under an open editor is a change applied
	// by an agent, and the fields and tags follow `data` to mount the page again.
	const loaded = untrack(() => data);

	let logoUrl = $state(loaded.logoUrl);
	let bannerUrl = $state(loaded.bannerUrl);

	let education = $derived(data.education);

	let pageTitle = $derived(education.institution || 'Education');

	// Form states
	const loadedBasics = basicsOf(loaded.education);
	let editInstitution = $state(loadedBasics.institution);
	let editArea = $state(loadedBasics.area);
	let editStudyType = $state(loadedBasics.studyType);
	let editLevel = $state(loadedBasics.level);
	let editLocation = $state(loadedBasics.location);
	let editUrl = $state(loadedBasics.url);
	let editGraduationYear = $state(loadedBasics.graduationYear);
	let editStartDate = $state(loadedBasics.startDate);
	let editEndDate = $state(loadedBasics.endDate);
	let editSummary = $state(loadedBasics.summary);
	let editTags = $state<string[]>(
		Array.isArray(loaded.education.tags) ? (loaded.education.tags as string[]) : []
	);
	let showDeleteConfirm = $state(false);

	function formatDate(date: Date | string | null): string {
		if (!date) return '';
		const d = typeof date === 'string' ? new Date(date) : date;
		return d.toISOString().split('T')[0];
	}

	// The whole card is one PATCH, so it's one auto-saved field with one undo
	// window — same shape as the other profile detail pages.
	type EducationBasics = {
		institution: string;
		area: string;
		studyType: string;
		location: string;
		url: string;
		graduationYear: string;
		startDate: string;
		endDate: string;
		summary: string;
		/** EQF 1-8 as a string, or "" to read it from the degree type. */
		level: string;
	};
	/** A loaded entry as the form holds it. */
	function basicsOf(e: PageData['education']): EducationBasics {
		return {
			institution: e.institution || '',
			area: e.area || '',
			studyType: e.study_type || '',
			location: e.location || '',
			url: e.url || '',
			graduationYear: e.graduation_year?.toString() || '',
			startDate: formatDate(e.start_date),
			endDate: formatDate(e.end_date),
			summary: e.summary || '',
			level: e.level ? String(e.level) : ''
		};
	}
	/** Form state as the API expects it. Both sides of the diff go through here. */
	function basicsBody(v: EducationBasics) {
		return {
			institution: v.institution,
			area: v.area,
			study_type: v.studyType,
			location: v.location,
			url: v.url,
			graduation_year: v.graduationYear || null,
			start_date: v.startDate || null,
			end_date: v.endDate || null,
			summary: v.summary,
			level: v.level ? Number(v.level) : null
		};
	}
	const basicsField = autoSaveField<EducationBasics>({
		armOnInteraction: true,
		initial: { ...loadedBasics },
		follow: () => basicsOf(data.education),
		save: async (v, prev) => {
			const body = patchBody(basicsBody(v), basicsBody(prev));
			if (!body) return;

			const response = await fetch(`/api/education/${education.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!response.ok) {
				const failed = await response.json().catch(() => ({}));
				throw new Error(failed.message || failed.error || `Save failed (${response.status})`);
			}
		},
		onSaved: (v) => {
			fieldHistory.saved('education', education.id);
			editInstitution = v.institution;
			editArea = v.area;
			editStudyType = v.studyType;
			editLocation = v.location;
			editUrl = v.url;
			editGraduationYear = v.graduationYear;
			editStartDate = v.startDate;
			editEndDate = v.endDate;
			editSummary = v.summary;
			editLevel = v.level;
		},
		equal: recordsEqual,
		debounceMs: 700
	});
	$effect(() =>
		basicsField.set({
			institution: editInstitution,
			area: editArea,
			studyType: editStudyType,
			location: editLocation,
			url: editUrl,
			graduationYear: editGraduationYear,
			startDate: editStartDate,
			endDate: editEndDate,
			summary: editSummary,
			level: editLevel
		})
	);

	// What a posting's education requirement is held against
	// (lib/job-requirements.ts). Left on "read from the degree type", the level
	// follows the text as it is edited.
	const LEVELS: { value: string; label: string }[] = [
		{ value: '1', label: '1: primary education, MBO 1' },
		{ value: '2', label: '2: lower secondary (VMBO, GCSE), MBO 2' },
		{ value: '3', label: '3: MBO 3' },
		{ value: '4', label: '4: upper secondary (HAVO, VWO, A-levels), MBO 4' },
		{ value: '5', label: '5: associate degree, short-cycle higher education' },
		{ value: '6', label: "6: bachelor's, HBO" },
		{ value: '7', label: "7: master's, WO master" },
		{ value: '8', label: '8: doctorate (PhD)' }
	];
	let readLevel = $derived(eqfOfStudyType(editStudyType, editArea));
</script>

<svelte:head>
	<title>{pageTitle} - Education - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6" use:armOn={basicsField.arm}>
	<!-- Header -->
	<div class="flex items-center gap-4">
		<a
			href={resolve('profile/education')}
			class="flex items-center gap-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-4 w-4" />
			<span class="text-sm">All Education</span>
		</a>
	</div>

	<div class="flex items-center gap-4">
		{#if logoUrl}
			<img
				src={logoUrl}
				alt="{education.institution} logo"
				class="h-12 w-12 rounded-lg object-cover"
			/>
		{:else}
			<div class="flex h-12 w-12 items-center justify-center rounded-lg bg-[var(--dash-bg)]">
				<FontAwesomeIcon icon={faGraduationCap} class="h-6 w-6 text-[var(--dash-primary)]" />
			</div>
		{/if}
		<div>
			<h1 class="text-2xl font-bold text-[var(--dash-text)]">Edit Education</h1>
			<p class="text-[var(--dash-text-secondary)]">
				{education.institution}
				{#if education.area}
					- {education.area}{/if}
			</p>
		</div>
	</div>

	<!-- Basic Info -->
	<Card padding="lg">
		<h2 class="mb-4 text-lg font-semibold text-[var(--dash-text)]">Basic Information</h2>
		<div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
			<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
				<div class="group/field">
					<div class="mb-1 flex items-center justify-between gap-2">
						<label for="edit-institution" class="block text-sm font-medium text-[var(--dash-text)]">
							Institution <span class="text-[var(--dash-error)]">*</span>
						</label>
						<FieldHistory
							entity="education"
							id={education.id}
							field="institution"
							label="Institution"
							onrestore={(v) => (editInstitution = v)}
						/>
					</div>
					<input
						type="text"
						id="edit-institution"
						bind:value={editInstitution}
						required
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>

				<TranslatableField
					entity="education"
					id={education.id}
					history
					field="area"
					label="Field of Study"
					bind:value={editArea}
				/>

				<TranslatableField
					entity="education"
					id={education.id}
					history
					field="study_type"
					label="Degree Type"
					bind:value={editStudyType}
					placeholder="e.g., Bachelor's, Master's, PhD"
				/>

				<div>
					<label for="edit-level" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
						Level
					</label>
					<select
						id="edit-level"
						bind:value={editLevel}
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					>
						<option value="">
							{readLevel
								? `Read from the degree type: ${LEVELS[readLevel - 1].label}`
								: 'Read from the degree type: not recognised'}
						</option>
						{#each LEVELS as level (level.value)}
							<option value={level.value}>{level.label}</option>
						{/each}
					</select>
					<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
						On the European Qualifications Framework. Job matches use it to check a posting's
						education requirement.
					</p>
				</div>

				<div class="group/field">
					<div class="mb-1 flex items-center justify-between gap-2">
						<label for="edit-location" class="block text-sm font-medium text-[var(--dash-text)]">
							Location
						</label>
						<FieldHistory
							entity="education"
							id={education.id}
							field="location"
							label="Location"
							onrestore={(v) => (editLocation = v)}
						/>
					</div>
					<input
						type="text"
						id="edit-location"
						bind:value={editLocation}
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>

				<div class="group/field">
					<div class="mb-1 flex items-center justify-between gap-2">
						<label for="edit-url" class="block text-sm font-medium text-[var(--dash-text)]">
							Website URL
						</label>
						<FieldHistory
							entity="education"
							id={education.id}
							field="url"
							label="Website URL"
							onrestore={(v) => (editUrl = v)}
						/>
					</div>
					<input
						type="url"
						id="edit-url"
						bind:value={editUrl}
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>

				<div>
					<label
						for="edit-graduation-year"
						class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
					>
						Graduation Year
					</label>
					<input
						type="number"
						id="edit-graduation-year"
						bind:value={editGraduationYear}
						min="1950"
						max="2100"
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>

				<div>
					<label
						for="edit-start-date"
						class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
					>
						Start Date
					</label>
					<input
						type="date"
						autocomplete="off"
						id="edit-start-date"
						bind:value={editStartDate}
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>

				<div>
					<label for="edit-end-date" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
						End Date
					</label>
					<input
						type="date"
						autocomplete="off"
						id="edit-end-date"
						bind:value={editEndDate}
						class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
					/>
				</div>
			</div>

			<TranslatableField
				entity="education"
				id={education.id}
				history
				field="summary"
				label="Summary"
				multiline
				rows={5}
				bind:value={editSummary}
				placeholder="Brief description of your studies, achievements, etc."
			/>
		</div>
		<div class="mt-4 flex justify-end">
			<AutoSaveIndicator field={basicsField} />
		</div>
	</Card>

	<!-- Portfolio Images -->
	<Card padding="lg">
		<h2 class="mb-2 text-lg font-semibold text-[var(--dash-text)]">Portfolio Images</h2>
		<p class="mb-4 text-sm text-[var(--dash-text-secondary)]">
			These images are used for your portfolio display. They are not required for job search or
			scoring.
		</p>
		<div class="flex gap-6">
			<div class="max-w-xs">
				<MediaUpload
					entityType="education"
					entityId={education.id}
					field="logo"
					currentUrl={logoUrl}
					label="Institution Logo"
					showHint={false}
					onUpload={(url) => (logoUrl = url)}
					onDelete={() => (logoUrl = null)}
				/>
			</div>
			<div class="flex-1">
				<MediaUpload
					entityType="education"
					entityId={education.id}
					field="banner"
					currentUrl={bannerUrl}
					label="Institution Banner"
					showHint={false}
					onUpload={(url) => (bannerUrl = url)}
					onDelete={() => (bannerUrl = null)}
				/>
			</div>
		</div>
		<p class="mt-3 text-xs text-[var(--dash-text-secondary)]">JPEG, PNG, WebP, or GIF. Max 5MB.</p>
	</Card>

	<!-- Version Tags -->
	<VersionTags
		bind:tags={editTags}
		apiUrl={`/api/education/${education.id}`}
		stored={education.tags}
	/>

	<DeleteEntry
		what="this education entry"
		consequence="This cannot be undone."
		onclick={() => (showDeleteConfirm = true)}
	/>
</div>

<ConfirmModal
	isOpen={showDeleteConfirm}
	title="Delete Education"
	message="Are you sure you want to permanently delete this education entry? This action cannot be undone."
	confirmLabel="Delete"
	onCancel={() => (showDeleteConfirm = false)}
	onConfirm={() => {
		showDeleteConfirm = false;
		const form = document.createElement('form');
		form.method = 'POST';
		form.action = '/profile/education?/delete';
		const input = document.createElement('input');
		input.type = 'hidden';
		input.name = 'id';
		input.value = String(education.id);
		form.appendChild(input);
		document.body.appendChild(form);
		form.submit();
	}}
/>
