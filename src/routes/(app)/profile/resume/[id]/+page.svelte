<script lang="ts">
	import type { ActionData, PageData } from './$types';
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faArrowLeft,
		faBriefcase,
		faCode,
		faCogs,
		faFileAlt,
		faGraduationCap,
		faStar,
		faTrash
	} from '@fortawesome/free-solid-svg-icons';
	import Card from '../../../components/Card.svelte';
	import VersionWordings from '#lib/components/VersionWordings.svelte';
	import ConfirmModal from '../../components/ConfirmModal.svelte';
	import { CONTACT_FIELDS, isContactHidden } from '#lib/resume-contact-fields.ts';
	import { ANONYMOUS_DESCRIPTION, isAnonymous } from '#lib/resume-anonymity.ts';
	import { hidesRemotePlace } from '#lib/work-mode.ts';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let version = $derived(data.version);
	let versionTitle = $derived(version.name || version.slug || 'Version');
	let showDeleteModal = $state(false);
	// The delete dialog: what deleting would touch, and where the items tagged
	// for this version alone go. '' keeps them off every document.
	let impact = $derived(data.deleteImpact);
	let moveToId = $state('');
	const SHOW_ONLY_HERE = 8;
	let showAdvanced = $state(false);

	// Form states follow `data` (a submit with use:enhance reloads it); editing
	// overrides them until it changes again.
	let editName = $derived(data.version.name || '');
	let editSlug = $derived(data.version.slug || '');
	let editExtendsIds = $derived<number[]>([...data.version.extendsIds]);
	let editPublicResume = $derived(data.publicResumeVersionId === data.version.id);
	let editPublicCv = $derived(data.publicCvVersionId === data.version.id);
	let editBaseResume = $derived(data.baseResumeVersionId === data.version.id);
	let editBaseCv = $derived(data.baseCvVersionId === data.version.id);
	let slugManual = $state(false);

	const contactFields = $derived([...CONTACT_FIELDS, ...data.otherContacts]);
	const contactVisibility = (toggles: unknown) =>
		Object.fromEntries(contactFields.map((f) => [f.key, !isContactHidden(f.key, toggles)]));
	// Deep `$state`, built inside a function: the checkboxes write one key at a
	// time, which a bare `$derived` would not notice.
	function contactState(toggles: unknown) {
		const visible = $state<Record<string, boolean>>(contactVisibility(toggles));
		return visible;
	}
	let editContactVisible = $derived(contactState(data.version.toggles));
	let editAnonymous = $derived(isAnonymous(data.version.toggles));
	let editRemoteWithoutPlace = $derived(hidesRemotePlace(data.version.toggles));

	function slugify(text: string): string {
		return text
			.toLowerCase()
			.trim()
			.replace(/[^\w\s-]/g, '')
			.replace(/[\s_]+/g, '-')
			.replace(/-+/g, '-')
			.replace(/^-+|-+$/g, '');
	}

	function handleNameInput() {
		if (!slugManual) {
			editSlug = slugify(editName);
		}
	}

	// A hand-typed slug starts over with the fields.
	$effect(() => {
		void data;
		slugManual = false;
	});

	let tagUsage = $derived(data.tagUsage);
	let hasTaggedItems = $derived(
		tagUsage.workExperiences.length > 0 ||
			tagUsage.education.length > 0 ||
			tagUsage.sideProjects.length > 0 ||
			tagUsage.skills.length > 0 ||
			tagUsage.achievements.length > 0
	);

	function getReplacedPublicResumeName(): string | null {
		if (!data.publicResumeVersionId || data.publicResumeVersionId === version.id) return null;
		const v = data.allVersions.find((v) => v.id === data.publicResumeVersionId);
		return v?.name || v?.slug || null;
	}

	function getReplacedPublicCvName(): string | null {
		if (!data.publicCvVersionId || data.publicCvVersionId === version.id) return null;
		const v = data.allVersions.find((v) => v.id === data.publicCvVersionId);
		return v?.name || v?.slug || null;
	}

	/** The version another one replaces as where tailoring starts, or null. */
	function replacedName(currentId: number | null): string | null {
		if (!currentId || currentId === version.id) return null;
		const v = data.allVersions.find((v) => v.id === currentId);
		return v?.name || v?.slug || null;
	}
</script>

<svelte:head>
	<title>{versionTitle} - Resumes & CVs - Smart Job Seeker</title>
</svelte:head>

<div class="space-y-6">
	<!-- Header with back link -->
	<div>
		<a
			href={resolve('profile/resume')}
			class="flex items-center gap-2 text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
		>
			<FontAwesomeIcon icon={faArrowLeft} class="h-4 w-4" />
			<span class="text-sm">All Resume Versions</span>
		</a>
	</div>
	<div class="flex items-center gap-2">
		<FontAwesomeIcon icon={faFileAlt} class="h-5 w-5 text-indigo-600" />
		<h2 class="text-lg font-semibold text-[var(--dash-text)]">
			{version.name || version.slug || 'Untitled Version'}
		</h2>
	</div>

	{#if form?.error}
		<div class="rounded-lg border border-[var(--dash-error)] bg-[var(--dash-error-light)] p-4">
			<p class="text-sm text-[var(--dash-error)]">{form.error}</p>
		</div>
	{/if}

	{#if form?.success}
		<div
			class="rounded-lg border border-[var(--dash-success)] bg-[var(--dash-success-light,#dcfce7)] p-4"
		>
			<p class="text-sm text-[var(--dash-success)]">Version updated.</p>
		</div>
	{/if}

	{#if form && 'pdfsNotMade' in form && form.pdfsNotMade}
		<div
			role="status"
			class="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-[var(--dash-text)]"
		>
			The version is saved, but its PDFs weren't made again. {form.pdfsNotMade}
		</div>
	{/if}

	<form method="POST" action="?/update" use:enhance>
		<Card padding="responsive">
			<div class="space-y-6">
				<!-- Basic Info -->
				<div>
					<h3 class="mb-4 text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">
						Basic Info
					</h3>
					<div>
						<label for="edit-name" class="mb-1 block text-sm font-medium text-[var(--dash-text)]">
							Name
						</label>
						<input
							type="text"
							id="edit-name"
							name="name"
							bind:value={editName}
							oninput={handleNameInput}
							placeholder="e.g., Full Stack Developer Resume"
							class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
						/>
					</div>

					<!-- Hidden slug field -->
					<input type="hidden" name="slug" value={editSlug} />

					<!-- Advanced toggle -->
					<button
						type="button"
						onclick={() => (showAdvanced = !showAdvanced)}
						class="mt-3 text-xs text-[var(--dash-text-secondary)] transition-colors hover:text-[var(--dash-primary)]"
					>
						{showAdvanced ? 'Hide' : 'Show'} advanced options
					</button>

					{#if showAdvanced}
						<div class="mt-3 space-y-4 border-t border-[var(--dash-border)] pt-4">
							<div>
								<label
									for="edit-slug"
									class="mb-1 block text-sm font-medium text-[var(--dash-text)]"
								>
									Slug
								</label>
								<input
									type="text"
									id="edit-slug"
									bind:value={editSlug}
									oninput={() => (slugManual = true)}
									pattern="[a-z0-9][a-z0-9-]*[a-z0-9]"
									class="w-full rounded-md border border-[var(--dash-border)] px-3 py-2 font-mono text-sm focus:border-transparent focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
								/>
								<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
									Auto-generated from name. Used in URLs and version tags.
								</p>
							</div>

							{#if data.allVersions.length > 0}
								<div>
									<p class="mb-2 block text-sm font-medium text-[var(--dash-text)]">Extends</p>
									<div class="flex flex-wrap gap-x-4 gap-y-2">
										{#each data.allVersions as v (v.id)}
											<label
												class="flex cursor-pointer items-center gap-1.5 text-sm text-[var(--dash-text)]"
											>
												<input
													type="checkbox"
													name="extendsIds"
													value={v.id}
													checked={editExtendsIds.includes(v.id)}
													onchange={(e) => {
														if (e.currentTarget.checked) {
															editExtendsIds = [...editExtendsIds, v.id];
														} else {
															editExtendsIds = editExtendsIds.filter((id) => id !== v.id);
														}
													}}
													class="rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
												/>
												{v.name || v.slug || 'Untitled'}
											</label>
										{/each}
									</div>
									<p class="mt-1 text-xs text-[var(--dash-text-muted)]">
										Inherit tags and toggles from other versions
									</p>
								</div>
							{/if}
						</div>
					{/if}
				</div>

				<!-- Public Access -->
				<div>
					<h3 class="mb-1 text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">
						Public Access
					</h3>
					<p class="mb-3 text-xs text-[var(--dash-text-secondary)]">
						For trackable links with view limits and expiration, use <a
							href={resolve('profile/share')}
							class="text-[var(--dash-primary)] hover:underline"
						>
							Share Links
						</a>.
					</p>
					<div class="space-y-2">
						<label class="flex cursor-pointer items-start gap-1.5 text-sm text-[var(--dash-text)]">
							<input
								type="checkbox"
								name="publicResume"
								bind:checked={editPublicResume}
								class="mt-0.5 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
							/>
							<span>
								Use as public resume
								{#if getReplacedPublicResumeName() && editPublicResume}
									<span class="text-xs text-[var(--dash-warning)]">
										(replaces {getReplacedPublicResumeName()})
									</span>
								{/if}
							</span>
						</label>
						<label class="flex cursor-pointer items-start gap-1.5 text-sm text-[var(--dash-text)]">
							<input
								type="checkbox"
								name="publicCv"
								bind:checked={editPublicCv}
								class="mt-0.5 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
							/>
							<span>
								Use as public CV
								{#if getReplacedPublicCvName() && editPublicCv}
									<span class="text-xs text-[var(--dash-warning)]">
										(replaces {getReplacedPublicCvName()})
									</span>
								{/if}
							</span>
						</label>
					</div>
				</div>

				<!-- Tailoring -->
				<div>
					<h3 class="mb-1 text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">
						Tailoring
					</h3>
					<p class="mb-3 text-xs text-[var(--dash-text-secondary)]">
						What a resume or CV made for a job starts from, and what an application sends when you
						have not picked a version. Nobody else sees it.
					</p>
					<div class="space-y-2">
						<label class="flex cursor-pointer items-start gap-1.5 text-sm text-[var(--dash-text)]">
							<input
								type="checkbox"
								name="baseResume"
								bind:checked={editBaseResume}
								class="mt-0.5 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
							/>
							<span>
								Start tailored resumes from this version
								{#if replacedName(data.baseResumeVersionId) && editBaseResume}
									<span class="text-xs text-[var(--dash-warning)]">
										(replaces {replacedName(data.baseResumeVersionId)})
									</span>
								{/if}
							</span>
						</label>
						<label class="flex cursor-pointer items-start gap-1.5 text-sm text-[var(--dash-text)]">
							<input
								type="checkbox"
								name="baseCv"
								bind:checked={editBaseCv}
								class="mt-0.5 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
							/>
							<span>
								Start tailored CVs from this version
								{#if replacedName(data.baseCvVersionId) && editBaseCv}
									<span class="text-xs text-[var(--dash-warning)]">
										(replaces {replacedName(data.baseCvVersionId)})
									</span>
								{/if}
							</span>
						</label>
					</div>
				</div>

				<!-- Contact Details -->
				<div>
					<h3 class="mb-1 text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">
						Contact Details
					</h3>
					<p class="mb-3 text-xs text-[var(--dash-text-secondary)]">
						Uncheck a field to hide it on this version's resume &amp; CV. Fields you leave empty on
						your profile never appear regardless. Your profiles on other sites are listed here once
						you tick them for resumes &amp; CVs on
						<a href={resolve('profile/edit')} class="text-[var(--dash-primary)] hover:underline">
							Basic Info
						</a>.
					</p>
					<div class="flex flex-wrap gap-x-4 gap-y-2">
						{#each data.otherContacts as field (field.key)}
							<input type="hidden" name="contactOffered" value={field.key} />
						{/each}
						{#each contactFields as field (field.key)}
							<label
								class="flex cursor-pointer items-center gap-1.5 text-sm text-[var(--dash-text)]"
							>
								<input
									type="checkbox"
									name="contactVisible"
									value={field.key}
									checked={editContactVisible[field.key]}
									onchange={(e) => (editContactVisible[field.key] = e.currentTarget.checked)}
									class="rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
								/>
								{field.label}
							</label>
						{/each}
					</div>
				</div>

				<!-- Remote roles: whether their employer's place helps depends on who
				     reads this version (REMOTE_WITHOUT_PLACE_TOGGLE in work-mode.ts). -->
				<div>
					<h3 class="mb-1 text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">
						Remote roles
					</h3>
					<label class="flex cursor-pointer items-start gap-1.5 text-sm text-[var(--dash-text)]">
						<input
							type="checkbox"
							name="remoteWithoutPlace"
							checked={editRemoteWithoutPlace}
							onchange={(e) => (editRemoteWithoutPlace = e.currentTarget.checked)}
							class="mt-0.5 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
						/>
						<span>
							Print "Remote" without the employer's place
							<span class="block text-xs text-[var(--dash-text-secondary)]">
								A remote role then reads "Remote" instead of "Austin, US (remote)". Useful for a
								reader nearby, to whom a city abroad says nothing. The role keeps its location on
								your profile. Versions built on this one do the same.
							</span>
						</span>
					</label>
				</div>

				<!-- Anonymous: what this version says about who the applicant is, the
				     same kind of decision as the contact fields above. -->
				<div>
					<h3 class="mb-1 text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">
						Anonymous
					</h3>
					<label class="flex cursor-pointer items-start gap-1.5 text-sm text-[var(--dash-text)]">
						<input
							type="checkbox"
							name="anonymous"
							checked={editAnonymous}
							onchange={(e) => (editAnonymous = e.currentTarget.checked)}
							class="mt-0.5 rounded border-[var(--dash-border)] text-[var(--dash-primary)] focus:ring-[var(--dash-primary)]"
						/>
						<span>
							Leave out who you are
							<span class="block text-xs text-[var(--dash-text-secondary)]">
								For an employer that reads applications without names. {ANONYMOUS_DESCRIPTION} Versions
								built on this one are anonymous too.
							</span>
						</span>
					</label>
					{#if data.anonymousThrough}
						<p class="mt-2 text-xs text-[var(--dash-text-secondary)]">
							Already anonymous, because it builds on {data.anonymousThrough}.
						</p>
					{/if}
				</div>

				<!-- Actions -->
				<div class="flex justify-end border-t border-[var(--dash-border)] pt-2">
					<button
						type="submit"
						class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white transition-colors hover:bg-[var(--dash-primary-hover)]"
					>
						Save
					</button>
				</div>
			</div>
		</Card>
	</form>

	<!-- Which of the profile's alternative wordings this version prints. Above
	     Tagged Items because it is the same question one level up: tags decide
	     which ITEMS this version shows, this decides what its header and its
	     roles' titles SAY. Keyed on the version, because the picker keeps the
	     picks it was mounted with and this page is one route for every version. -->
	{#if data.wordings.length > 0}
		<Card padding="responsive">
			<h3 class="mb-3 text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">
				Wording
			</h3>
			{#key version.id}
				<VersionWordings versionId={version.id} wordings={data.wordings} />
			{/key}
		</Card>
	{/if}

	<!-- Tagged Items -->
	<Card padding="responsive">
		<h3 class="mb-3 text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">
			Tagged Items
		</h3>
		{#if !hasTaggedItems}
			<p class="text-sm text-[var(--dash-text-secondary)]">
				No items are tagged with this version yet. Add the <code
					class="rounded bg-[var(--dash-bg)] px-1.5 py-0.5 font-mono text-xs"
				>
					{version.slug}
				</code> tag to work experiences, education, or side projects to include them in this version.
			</p>
		{:else}
			<div class="tagged-items space-y-4">
				{#if tagUsage.workExperiences.length > 0}
					<div>
						<div class="mb-2 flex items-center gap-1.5">
							<FontAwesomeIcon
								icon={faBriefcase}
								class="h-3.5 w-3.5 text-[var(--dash-text-secondary)]"
							/>
							<span
								class="text-xs font-medium tracking-wide text-[var(--dash-text-secondary)] uppercase"
							>
								Work Experience
							</span>
						</div>
						<div class="flex flex-wrap gap-2">
							{#each tagUsage.workExperiences as item (item.id)}
								<a
									href={resolve('/(app)/profile/(data)/work-experience/[id]', {
										id: String(item.id)
									})}
									class="dash-link-ext"
								>
									{item.name || 'Untitled'}
								</a>
							{/each}
						</div>
					</div>
				{/if}

				{#if tagUsage.education.length > 0}
					<div>
						<div class="mb-2 flex items-center gap-1.5">
							<FontAwesomeIcon
								icon={faGraduationCap}
								class="h-3.5 w-3.5 text-[var(--dash-text-secondary)]"
							/>
							<span
								class="text-xs font-medium tracking-wide text-[var(--dash-text-secondary)] uppercase"
							>
								Education
							</span>
						</div>
						<div class="flex flex-wrap gap-2">
							{#each tagUsage.education as item (item.id)}
								<a
									href={resolve('/(app)/profile/(data)/education/[id]', { id: String(item.id) })}
									class="dash-link-ext"
								>
									{item.name || 'Untitled'}
								</a>
							{/each}
						</div>
					</div>
				{/if}

				{#if tagUsage.sideProjects.length > 0}
					<div>
						<div class="mb-2 flex items-center gap-1.5">
							<FontAwesomeIcon
								icon={faCode}
								class="h-3.5 w-3.5 text-[var(--dash-text-secondary)]"
							/>
							<span
								class="text-xs font-medium tracking-wide text-[var(--dash-text-secondary)] uppercase"
							>
								Side Projects
							</span>
						</div>
						<div class="flex flex-wrap gap-2">
							{#each tagUsage.sideProjects as item (item.id)}
								<a
									href={resolve('/(app)/profile/(data)/side-projects/[id]', {
										id: String(item.id)
									})}
									class="dash-link-ext"
								>
									{item.name || 'Untitled'}
								</a>
							{/each}
						</div>
					</div>
				{/if}

				{#if tagUsage.skills.length > 0}
					<div>
						<div class="mb-2 flex items-center gap-1.5">
							<FontAwesomeIcon
								icon={faCogs}
								class="h-3.5 w-3.5 text-[var(--dash-text-secondary)]"
							/>
							<span
								class="text-xs font-medium tracking-wide text-[var(--dash-text-secondary)] uppercase"
							>
								Skills
							</span>
						</div>
						<div class="flex flex-wrap gap-2">
							{#each tagUsage.skills as item (item.id)}
								<a href={resolve('profile/skills')} class="dash-link-ext">
									{item.name || 'Untitled'}
								</a>
							{/each}
						</div>
					</div>
				{/if}

				{#if tagUsage.achievements.length > 0}
					<div>
						<div class="mb-2 flex items-center gap-1.5">
							<FontAwesomeIcon
								icon={faStar}
								class="h-3.5 w-3.5 text-[var(--dash-text-secondary)]"
							/>
							<span
								class="text-xs font-medium tracking-wide text-[var(--dash-text-secondary)] uppercase"
							>
								Achievements
							</span>
						</div>
						<div class="flex flex-wrap gap-2">
							{#each tagUsage.achievements as item (item.id)}
								<a
									href={resolve('/(app)/profile/(data)/work-experience/[id]', {
										id: String(item.work_experience_id)
									})}
									class="dash-link-ext"
								>
									{item.name || 'Untitled'}
								</a>
							{/each}
						</div>
					</div>
				{/if}
			</div>
		{/if}
	</Card>

	<!-- Danger Zone -->
	<Card padding="lg">
		<div class="space-y-3">
			<div class="mb-2 flex items-center gap-2">
				<FontAwesomeIcon icon={faTrash} class="h-4 w-4 text-[var(--dash-text-secondary)]" />
				<h2 class="text-sm font-semibold tracking-wide text-[var(--dash-text)] uppercase">
					Danger Zone
				</h2>
			</div>

			<p class="text-sm text-[var(--dash-text-secondary)]">
				Permanently remove this resume version. Associated share links may stop working.
			</p>

			<button
				type="button"
				onclick={() => (showDeleteModal = true)}
				class="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-500 transition-colors hover:border-red-500/50 hover:bg-red-500/20"
			>
				<FontAwesomeIcon icon={faTrash} class="h-3 w-3" />
				Delete Version
			</button>
		</div>
	</Card>
</div>

<!-- Delete Confirmation Modal -->
<ConfirmModal
	isOpen={showDeleteModal}
	title="Delete Version"
	message="Are you sure you want to delete this resume version? Associated share links may stop working. This action cannot be undone."
	confirmLabel="Delete"
	onCancel={() => (showDeleteModal = false)}
	onConfirm={() => {
		const form = document.createElement('form');
		form.method = 'POST';
		form.action = `?/delete`;
		if (moveToId) {
			const input = document.createElement('input');
			input.type = 'hidden';
			input.name = 'moveTo';
			input.value = moveToId;
			form.appendChild(input);
		}
		document.body.appendChild(form);
		form.submit();
	}}
>
	{#if impact}
		<ul class="list-disc space-y-1 pl-5 text-sm text-[var(--dash-text-secondary)]">
			{#if impact.publicResume || impact.publicCv}
				<li>
					It is your public {impact.publicResume && impact.publicCv
						? 'resume and CV'
						: impact.publicResume
							? 'resume'
							: 'CV'}. Nothing is public until you pick another.
				</li>
			{/if}
			{#if impact.baseResume || impact.baseCv}
				<li>
					Tailored {impact.baseResume && impact.baseCv
						? 'resumes and CVs start'
						: impact.baseResume
							? 'resumes start'
							: 'CVs start'} from it. They start from your whole profile until you pick another.
				</li>
			{/if}
			{#if impact.builtOnIt > 0}
				<li>
					{impact.builtOnIt}
					{impact.builtOnIt === 1 ? 'version is' : 'versions are'} built on it. They keep their own choices
					but lose this one as their starting point.
				</li>
			{/if}
			{#if impact.sentWith > 0}
				<li>
					{impact.sentWith}
					{impact.sentWith === 1 ? 'application was' : 'applications were'} sent with it. They keep that
					record, without a link to the version.
				</li>
			{/if}
		</ul>
		{#if impact.onlyHere.length > 0}
			<div class="mt-3 rounded-lg border border-[var(--dash-border)] p-3 text-sm">
				<p class="text-[var(--dash-text)]">
					{impact.onlyHere.length}
					{impact.onlyHere.length === 1 ? 'item is' : 'items are'} tagged for this version only:
				</p>
				<ul class="mt-1 space-y-0.5 text-[var(--dash-text-secondary)]">
					{#each impact.onlyHere.slice(0, SHOW_ONLY_HERE) as item, i (i)}
						<li>{item.kind}: {item.label}</li>
					{/each}
					{#if impact.onlyHere.length > SHOW_ONLY_HERE}
						<li>and {impact.onlyHere.length - SHOW_ONLY_HERE} more</li>
					{/if}
				</ul>
				<label class="mt-2 flex flex-col gap-1 text-[var(--dash-text)]">
					Where they go
					<select
						bind:value={moveToId}
						class="rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1"
					>
						<option value="">Keep them off every document</option>
						{#each data.allVersions as other (other.id)}
							<option value={String(other.id)}>Move them to {other.name || other.slug}</option>
						{/each}
					</select>
				</label>
			</div>
		{/if}
	{/if}
</ConfirmModal>

<style>
	:global(.tagged-items .dash-link-ext) {
		border-radius: 0.375rem;
	}
</style>
