<script lang="ts">
	import DocumentSheet, {
		SHEET_BULLETS,
		SHEET_LEAD,
		SHEET_LIST,
		SHEET_PROSE
	} from '#lib/components/DocumentSheet.svelte';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import { page } from '$app/state';
	import { formatCertificateYears, formatDateRangeCompact } from '#lib/tools/date-utils.ts';
	import {
		proficiencyLabel,
		templateLabel,
		type TemplateLabelKey
	} from '#lib/resume-template-labels.ts';
	import ContactItem from './ContactItem.svelte';
	import { createProfileFilter } from './profile-filter';
	import {
		CONTACT_ENTITY,
		isContactHidden,
		otherContactKey,
		printedOtherProfiles
	} from '#lib/resume-contact-fields.ts';
	import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
	import { getDocumentEditing } from '#lib/components/document-editing.ts';
	import { resumeDocumentDescription, resumeDocumentTitle } from '#lib/resume-head.ts';
	import { hidesRemotePlace, rolePlace } from '#lib/work-mode.ts';
	import {
		roleProjectSummary,
		roleProjectLine,
		type DocumentRoleProject
	} from '#lib/document-role-projects.ts';

	interface Profile {
		name: string | null;
		title: string | null;
		subtitle: string | null;
		email_address: string | null;
		phone_number: string | null;
		location: string | null;
		location_url: string | null;
		location_timezone?: string | null;
		personal_website: string | null;
		linkedin_profile: string | null;
		github_profile: string | null;
		/** jsonb, read through `printedOtherProfiles`. */
		other_profiles?: unknown;
		summary: string | null;
		work_experiences: Array<{
			name: string | null;
			location: string | null;
			work_mode?: string | null;
			position: string | null;
			// Drizzle `date()` columns return strings; `timestamp()` returns Date.
			// The relevant columns are `date()`, so the wire type is string.
			start_date: string | null;
			end_date?: string | null;
			note?: string | null;
			work_experience_achievements?: Array<{
				description: string | null;
				tags: string[] | unknown;
			}>;
			work_experience_projects?: DocumentRoleProject[];
			// Drizzle `json()` columns surface as `unknown` until validated; the
			// template uses filterOnTags() which accepts both shapes.
			tags: string[] | unknown;
		}>;
		// Drizzle relation is `educations` (plural); singular was a stale name.
		educations: Array<{
			area: string | null;
			study_type: string | null;
			institution: string | null;
			location: string | null;
			summary: string | null;
			// Drizzle `date()` columns return strings; `timestamp()` returns Date.
			// The relevant columns are `date()`, so the wire type is string.
			start_date: string | null;
			end_date?: string | null;
			graduation_year?: number | null;
			tags?: string[] | unknown;
		}>;
		languages: Array<{
			name: string | null;
			language_code: string | null;
			proficiency: string | null;
		}>;
		nationality?: string | null;
		certificates: Array<{
			name: string;
			issuer: string | null;
			date: string | null;
			expiry_date?: string | null;
			url: string | null;
			tags?: string[] | unknown;
		}>;
		references: Array<{
			author: string | null;
			author_position: string | null;
			text: string | null;
		}>;
		tech_skill_categories: Array<{
			name: string | null;
			tags?: string[] | unknown;
			tech_skills: Array<{ name: string | null }>;
		}>;
		side_projects: Array<{
			name: string | null;
			project_role?: string | null;
			url: string | null;
			repo_url: string | null;
			stars: number | null;
			start_date: string | null;
			end_date?: string | null;
			summary: string | null;
			tags: string[] | unknown;
		}>;
		// `highlights` rows are loaded for the dashboard but the resume/CV
		// template doesn't render them. Type as unknown[] so we accept whatever
		// shape Drizzle returns without requiring this stale title/description
		// contract.
		highlights: unknown[];
		profile_versions: Array<{
			id: number;
			slug: string | null;
			toggles: string[] | unknown;
			// Drizzle relation rows from `profile_version_extensions` keyed on
			// extender_id. Each junction row has the extended_id (the parent
			// version this version extends).
			extension_links: Array<{
				id: number;
				extended_id: number | null;
				extender_id: number | null;
			}>;
			/** The version's per-item decisions, read by createProfileFilter. */
			overrides?: unknown;
		}>;
	}

	interface Props {
		profile: Profile;
		type?: string | null;
		versionId?: number | null;
		/** Render locale for the template chrome (headings, labels, "Present"). */
		locale?: string | null;
	}

	let { profile, type = null, versionId = null, locale = null }: Props = $props();

	// Only on the page that edits the document; undefined wherever it is shown.
	const edit = getDocumentEditing();

	// The profile tree arrives already overlaid with the locale's translations;
	// the chrome around it is localized from the static dictionary.
	const t = (key: TemplateLabelKey) => templateLabel(key, locale);
	const heading = (key: TemplateLabelKey) => t(key).toUpperCase();
	const presentLabel = $derived(t('present'));

	// Use versionId prop if provided, otherwise fall back to URL query param.
	// Derived, like everything below that reads the props, so the document renders
	// whatever profile it is given rather than the first.
	const versionFromUrl: string = $derived(page.url.searchParams.get('version') || '');
	const { filterOnTags, filterReferences, filterSkillCategories, toggles } = $derived(
		createProfileFilter(profile.profile_versions, type, versionId, versionFromUrl, edit?.decide)
	);

	const work_experiences = $derived(
		filterOnTags(profile.work_experiences, OVERRIDE_ENTITIES.workExperience)
	);
	// The CV prints them and the resume does not, unless this document's
	// version says otherwise about one: see REFERENCE_TAGS.
	const references = $derived(filterReferences(profile.references ?? []));
	// Their own tags only: tailoring decides nothing about a certificate, so
	// there is no override entity to pass.
	const certificates = $derived(filterOnTags(profile.certificates ?? []));
	const sideProjects = $derived(filterOnTags(profile.side_projects, OVERRIDE_ENTITIES.sideProject));
	const educations = $derived(filterOnTags(profile.educations, OVERRIDE_ENTITIES.education));

	const skillGroups = $derived(filterSkillCategories(profile.tech_skill_categories ?? []));

	/** A role's heading: the parts that are there, so none leaves an empty "| |". */
	function roleLine(job: Profile['work_experiences'][number]) {
		return [
			{ is: 'name', text: job.name },
			{
				is: 'place',
				text: rolePlace(job, locale, { hideRemotePlace: hidesRemotePlace(toggles) })
			},
			{ is: 'position', text: job.position },
			{
				is: 'dates',
				text: formatDateRangeCompact(job.start_date, job.end_date, presentLabel)
			}
		].filter((part) => part.text);
	}

	// Contact fields show when set and not hidden by a `hide:<key>` version toggle.
	const showContact = (key: string, value: string | null | undefined) =>
		!!value && (edit?.decide(CONTACT_ENTITY, key) ?? !isContactHidden(key, toggles));
	const contactItem = (key: string) => edit?.item(CONTACT_ENTITY, { id: key });
	const contactVisible = $derived({
		email: showContact('email', profile.email_address),
		phone: showContact('phone', profile.phone_number),
		location: showContact('location', profile.location),
		website: showContact('website', profile.personal_website),
		linkedin: showContact('linkedin', profile.linkedin_profile),
		github: showContact('github', profile.github_profile)
	});
	const otherProfiles = $derived(
		printedOtherProfiles(profile.other_profiles, toggles, type, edit?.decide)
	);
	const anyContact = $derived(
		Object.values(contactVisible).some(Boolean) || otherProfiles.length > 0
	);

	// Share-link preview (LinkedIn, Slack, WhatsApp) is built from these two.
	const headTitle = $derived(resumeDocumentTitle(profile));
	const headDescription = $derived(resumeDocumentDescription(profile));
</script>

<svelte:head>
	{#if !edit}
		<title>{headTitle}</title>
		<meta name="viewport" content="width=device-width, initial-scale=1.0" />
		<meta name="description" content={headDescription} />
		<meta property="og:title" content={headTitle} />
		<meta property="og:description" content={headDescription} />
	{/if}
</svelte:head>

<!-- A page never ends on a heading: it goes with the first lines under it. -->
{#snippet sectionHeading(key: TemplateLabelKey)}
	<h2 class="break-after-avoid text-sm font-bold">{heading(key)}</h2>
	<hr class="mt-1 mb-2 break-after-avoid" />
{/snippet}

<!--
	The gaps between sections and entries are margins, never line breaks: a page
	break drops a margin that falls on it, but prints an empty line at the top of
	the next page, and a block kept whole counts one in its height.
-->
<DocumentSheet>
	<!-- Header Section -->
	<header>
		<!-- An anonymous document has no name to lead with (server/profile/
		     anonymity.ts), so the title takes its place rather than leaving the
		     heading empty. -->
		<!-- Minimum heights, not fixed ones: on a phone the sheet takes the
		     screen's width (DocumentSheet), a long title wraps there, and a fixed
		     height let its second line run over the next one. -->
		<h1
			class="min-h-9 text-2xl font-bold"
			{...profile.name ? undefined : edit?.wording('profile', profile, 'title')}
		>
			{profile.name || profile.title}
		</h1>
		{#if profile.name}
			<h2 class="min-h-5 text-sm" {...edit?.wording('profile', profile, 'title')}>
				{profile.title}
			</h2>
		{/if}
		<h2 class="mt-1 min-h-5 text-xs" {...edit?.wording('profile', profile, 'subtitle')}>
			{profile.subtitle}
		</h2>
	</header>

	<!-- Contact Details -->
	{#if anyContact}
		<section class="mt-1 mb-5">
			<ul class={SHEET_LIST}>
				{#if contactVisible.email}
					<li {...contactItem('email')}>
						<ContactItem
							label={t('contactEmail')}
							href={profile.email_address}
							content={profile.email_address}
							type="email"
						/>
					</li>
				{/if}

				{#if contactVisible.phone}
					<li {...contactItem('phone')}>
						<ContactItem
							label={t('contactPhone')}
							href={profile.phone_number}
							content={profile.phone_number}
							type="phone"
						/>
					</li>
				{/if}

				{#if contactVisible.location}
					<li {...contactItem('location')}>
						<ContactItem
							label={t('contactLocation')}
							href={profile.location_url}
							content={profile.location}
						>
							{#if profile.location_timezone}
								({profile.location_timezone})
							{/if}
						</ContactItem>
					</li>
				{/if}

				{#if contactVisible.website}
					<li {...contactItem('website')}>
						<ContactItem
							label={t('contactWebsite')}
							href={profile.personal_website}
							content={profile.personal_website}
						/>
					</li>
				{/if}

				{#if contactVisible.linkedin}
					<li {...contactItem('linkedin')}>
						<ContactItem
							label="LinkedIn"
							href={profile.linkedin_profile}
							content={profile.linkedin_profile}
						/>
					</li>
				{/if}

				{#if contactVisible.github}
					<li {...contactItem('github')}>
						<ContactItem
							label="GitHub"
							href={profile.github_profile}
							content={profile.github_profile}
						/>
					</li>
				{/if}

				{#each otherProfiles as other (other.id)}
					<li {...contactItem(otherContactKey(other.id))}>
						<ContactItem label={other.name} href={other.url} content={other.url} />
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<!-- Summary -->
	{#if profile.summary || edit?.offers('profile', profile, 'summary')}
		<section class="mt-4 mb-5.5">
			{@render sectionHeading('summary')}

			<p class={['mt-1', SHEET_PROSE]} {...edit?.wording('profile', profile, 'summary')}>
				{profile.summary}
			</p>
		</section>
	{/if}

	<!-- Work Experience -->
	{#if work_experiences.length > 0}
		<section class="my-4">
			{@render sectionHeading('workExperience')}

			{#each work_experiences as job, index (index)}
				<!-- The PDF export moves a role a page break splits onto the next page
				     when that costs nothing (server/profile/page-breaks.ts). -->
				<div class="mb-2.5" data-keep-whole {...edit?.group(OVERRIDE_ENTITIES.workExperience, job)}>
					<!-- Joined, so a role with no place prints no empty "| |" between
					     the bars. -->
					<div class={['mb-1 break-after-avoid font-bold', SHEET_LEAD]}>
						{#each roleLine(job) as part, pi (pi)}{pi > 0 ? ' | ' : ''}{#if edit}<span
									{...part.is === 'name'
										? edit.item(OVERRIDE_ENTITIES.workExperience, job)
										: part.is === 'position'
											? edit.wording(OVERRIDE_ENTITIES.workExperience, job, 'position')
											: undefined}
								>
									{part.text}
								</span>{:else}{part.text}{/if}{/each}
					</div>

					{#if job.note}
						<p class="text-sm italic"><strong>{t('note')}:</strong> {job.note}</p>
					{/if}

					{#if job.work_experience_achievements && job.work_experience_achievements.length > 0}
						{@const filteredHighlights = filterOnTags(
							job.work_experience_achievements,
							OVERRIDE_ENTITIES.achievement
						)}
						{#if filteredHighlights.length > 0}
							<ul class={SHEET_BULLETS}>
								{#each filteredHighlights as highlight, index (index)}
									<li {...edit?.item(OVERRIDE_ENTITIES.achievement, highlight)}>
										{highlight.description}
									</li>
								{/each}
							</ul>
						{/if}
					{/if}

					<!-- The role's projects, under it: see document-role-projects.ts. They
					     line up with the text of its bullets, since at the left edge one
					     reads as the next job. Each prints whole, so no page ends on a
					     project's name with its summary overleaf. -->
					{#each filterOnTags(job.work_experience_projects ?? [], OVERRIDE_ENTITIES.roleProject) as project, pi (pi)}
						{@const summary = roleProjectSummary(project)}
						<div
							class="mt-2 ml-3 break-inside-avoid"
							{...edit?.item(OVERRIDE_ENTITIES.roleProject, project)}
						>
							<div class={['font-semibold', SHEET_LEAD]}>
								{roleProjectLine(project, presentLabel)}
							</div>
							{#if summary}
								<p class={['whitespace-pre-line', SHEET_PROSE]}>{summary}</p>
							{/if}
						</div>
					{/each}
				</div>
			{/each}
		</section>
	{/if}

	<!-- Skills -->
	{#if skillGroups.length > 0}
		<section class="my-4 break-inside-avoid">
			{@render sectionHeading('skills')}

			<ul class={SHEET_LIST}>
				{#each skillGroups as skillGroup, index (index)}
					<li {...edit?.group(OVERRIDE_ENTITIES.skillCategory, skillGroup)}>
						<span
							class="mr-1 font-bold"
							{...edit?.item(OVERRIDE_ENTITIES.skillCategory, skillGroup)}
						>
							{skillGroup.name}:
						</span>
						<span class="text-xs">
							{#if edit}
								{#each skillGroup.tech_skills as skill, si (si)}{si > 0 ? ' | ' : ''}<span
										{...edit.item(OVERRIDE_ENTITIES.skill, skill)}
									>
										{skill.name}
									</span>{/each}
								{@render edit.skillsEnd?.(skillGroup)}
							{:else}
								{skillGroup.tech_skills.map((s) => s.name ?? '').join(' | ')}
							{/if}
						</span>
					</li>
				{/each}
			</ul>
			{@render edit?.afterSkills?.()}
		</section>
	{/if}

	<!-- Side Projects -->
	{#if sideProjects.length > 0}
		<section class="my-4" {...edit?.section(OVERRIDE_ENTITIES.sideProject, sideProjects)}>
			{@render sectionHeading('sideProjects')}

			{#each sideProjects as project, index (index)}
				<div
					class="mb-3 break-inside-avoid"
					{...edit?.item(OVERRIDE_ENTITIES.sideProject, project)}
				>
					<div class={['mb-0 font-bold', SHEET_LEAD]}>
						{project.name}{#if project.project_role}{` | ${project.project_role}`}{/if} | {formatDateRangeCompact(
							project.start_date,
							project.end_date,
							presentLabel
						)}
					</div>

					<!-- On one line in the PDF; on a phone, where the sheet takes the
					     screen's width, a long address breaks rather than running
					     past the screen's edge. -->
					<div>
						<ExternalLink
							href={project.url}
							target="_blank"
							class="whitespace-nowrap underline hover:text-slate-600 max-sm:wrap-anywhere max-sm:whitespace-normal"
						>
							{project.url}
						</ExternalLink>
					</div>

					<div class={SHEET_PROSE}>{project.summary}</div>
				</div>
			{/each}
		</section>
	{/if}

	<!-- Education -->
	{#if educations.length > 0}
		<section class="my-3" {...edit?.section(OVERRIDE_ENTITIES.education, educations)}>
			{@render sectionHeading('education')}

			{#each educations as education, index (index)}
				<div
					class="mb-2 break-inside-avoid"
					{...edit?.item(OVERRIDE_ENTITIES.education, education)}
				>
					<div class="font-bold">
						{education.area}, {education.study_type}{#if type === 'cv'},

							{#if education.graduation_year}
								{t('graduationYear')} {education.graduation_year}
							{:else}
								{formatDateRangeCompact(education.start_date, education.end_date, presentLabel)}
							{/if}
						{/if} |
						{education.institution}, {education.location}
					</div>

					<div>
						{education.summary}
					</div>
				</div>
			{/each}
		</section>
	{/if}

	{#if certificates.length > 0}
		<!-- Certificates -->
		<section class="my-3 break-inside-avoid">
			{@render sectionHeading('certificates')}

			{#each certificates as cert, index (index)}
				<div>
					<!--
						Name, issuer and years as one comma-separated line. Each comma
						hugs the tag before it and lives with its space inside an
						expression: Svelte drops whitespace at the start of a block.
					-->
					<span class="font-bold">
						{cert.name}
					</span>{#if cert.issuer}{`, ${cert.issuer}`}{/if}{#if cert.date},
						{formatCertificateYears(cert.date, cert.expiry_date)}{/if}
				</div>
			{/each}
		</section>
	{/if}

	<!-- Languages -->
	{#if profile.languages && profile.languages.length > 0}
		<section class="my-3 break-inside-avoid">
			{@render sectionHeading('languages')}

			{#each profile.languages as language, index (index)}
				<div>
					{language.name}: {proficiencyLabel(language.proficiency, locale)}
				</div>
			{/each}
		</section>
	{/if}

	{#if toggles.includes('nationality') && profile.nationality}
		<!-- Nationality -->
		<section class="my-3 break-inside-avoid">
			{@render sectionHeading('nationality')}

			<div>
				{profile.nationality}
			</div>
		</section>
	{/if}

	{#if references.length > 0}
		<section class="mb-6" {...edit?.section(OVERRIDE_ENTITIES.reference, references)}>
			{@render sectionHeading('references')}

			{#each references as reference, index (index)}
				<div
					class="mb-2 break-inside-avoid"
					{...edit?.item(OVERRIDE_ENTITIES.reference, reference)}
				>
					<!--
						Name and role on one line, comma-separated, the way the References
						page labels the same row (`rowLabel` in profile/resources.ts) — a
						referee is "Eva Bakker, Co-founder of Tulip Labs" everywhere they
						appear. The role is translated by applyTranslations before this
						renders, so a non-English CV gets the overlay for free; the name is
						deliberately not translatable.
					-->
					<h3 class="font-bold">
						{reference.author}{#if reference.author_position}, {reference.author_position}{/if}
					</h3>
					<p class="italic">"{reference.text}"</p>
				</div>
			{/each}
			<p class="mt-2 break-before-avoid font-semibold">{t('referencesOnRequest')}</p>
		</section>
	{/if}
</DocumentSheet>
