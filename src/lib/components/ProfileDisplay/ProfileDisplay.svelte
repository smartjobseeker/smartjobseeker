<script lang="ts">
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
	import { isContactHidden } from '#lib/resume-contact-fields.ts';
	import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
	import { resumeDocumentDescription, resumeDocumentTitle } from '#lib/resume-head.ts';
	import { hidesRemotePlace, rolePlace } from '#lib/work-mode.ts';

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

	// The profile tree arrives already overlaid with the locale's translations;
	// the chrome around it is localized from the static dictionary.
	const t = (key: TemplateLabelKey) => templateLabel(key, locale);
	const heading = (key: TemplateLabelKey) => t(key).toUpperCase();
	const presentLabel = t('present');

	// Use versionId prop if provided, otherwise fall back to URL query param.
	// Derived, like everything below that reads the props, so the document renders
	// whatever profile it is given rather than the first.
	const versionFromUrl: string = $derived(page.url.searchParams.get('version') || '');
	const { filterOnTags, filterReferences, toggles } = $derived(
		createProfileFilter(profile.profile_versions, type, versionId, versionFromUrl)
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

	// Resolve visible skills per category up front: a category whose skills are
	// all hidden (all profile-only, say) must not print an empty bullet — nor
	// keep the SKILLS heading alive when it's the only category left.
	const skillGroups = $derived(
		filterOnTags(profile.tech_skill_categories ?? [], OVERRIDE_ENTITIES.skillCategory)
			.map((group) => ({
				name: group.name,
				skills: filterOnTags(group.tech_skills ?? [], OVERRIDE_ENTITIES.skill)
			}))
			.filter((group) => group.skills.length > 0)
	);

	// Contact fields show when set and not hidden by a `hide:<key>` version toggle.
	const showContact = (key: string, value: string | null | undefined) =>
		!!value && !isContactHidden(key, toggles);
	const contactVisible = $derived({
		email: showContact('email', profile.email_address),
		phone: showContact('phone', profile.phone_number),
		location: showContact('location', profile.location),
		website: showContact('website', profile.personal_website),
		linkedin: showContact('linkedin', profile.linkedin_profile),
		github: showContact('github', profile.github_profile)
	});
	const anyContact = $derived(Object.values(contactVisible).some(Boolean));

	// Share-link preview (LinkedIn, Slack, WhatsApp) is built from these two.
	const headTitle = $derived(resumeDocumentTitle(profile));
	const headDescription = $derived(resumeDocumentDescription(profile));
</script>

<svelte:head>
	<title>{headTitle}</title>
	<meta name="viewport" content="width=device-width, initial-scale=1.0" />
	<meta name="description" content={headDescription} />
	<meta property="og:title" content={headTitle} />
	<meta property="og:description" content={headDescription} />
</svelte:head>

<article
	class="mx-auto w-[782px] bg-white px-8 py-8 text-xs leading-relaxed text-black print:w-[initial] print:px-0 print:py-0"
>
	<!-- Header Section -->
	<header>
		<!-- An anonymous document has no name to lead with (server/profile/
		     anonymity.ts), so the title takes its place rather than leaving the
		     heading empty. -->
		<h1 class="h-9 text-2xl font-bold">{profile.name || profile.title}<br /><br /></h1>
		{#if profile.name}
			<h2 class="h-5 text-sm">{profile.title}<br /><br /></h2>
		{/if}
		<h2 class="mt-1 h-5 text-xs">{profile.subtitle}<br /><br /></h2>
	</header>

	<!-- Contact Details -->
	{#if anyContact}
		<section class="mt-1 mb-[-15px]">
			<ul class="ml-3 list-disc print:ml-4">
				{#if contactVisible.email}
					<li class="print:indent-[-3px]">
						<ContactItem
							label={t('contactEmail')}
							href={profile.email_address}
							content={profile.email_address}
							type="email"
						/>
					</li>
				{/if}

				{#if contactVisible.phone}
					<li class="print:indent-[-3px]">
						<ContactItem
							label={t('contactPhone')}
							href={profile.phone_number}
							content={profile.phone_number}
							type="phone"
						/>
					</li>
				{/if}

				{#if contactVisible.location}
					<li class="print:indent-[-3px]">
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
					<li class="print:indent-[-3px]">
						<ContactItem
							label={t('contactWebsite')}
							href={profile.personal_website}
							content={profile.personal_website}
						/>
					</li>
				{/if}

				{#if contactVisible.linkedin}
					<li class="print:indent-[-3px]">
						<ContactItem
							label="LinkedIn"
							href={profile.linkedin_profile}
							content={profile.linkedin_profile}
						/>
					</li>
				{/if}

				{#if contactVisible.github}
					<li class="print:indent-[-3px]">
						<ContactItem
							label="GitHub"
							href={profile.github_profile}
							content={profile.github_profile}
						/>
					</li>
				{/if}
			</ul>
			<br />
		</section>
	{/if}

	<!-- Summary -->
	{#if profile.summary}
		<section class="my-4">
			<h2 class="text-sm font-bold">{heading('summary')}</h2>

			<hr class="mt-1 mb-2" />

			<p class="mt-1 mb-[-30px] text-xs">{profile.summary}<br /><br /><br /></p>
		</section>
	{/if}

	<!-- Work Experience -->
	{#if work_experiences.length > 0}
		<section class="my-4 mb-[-20px]">
			<h2 class="h-5 text-sm font-bold">{heading('workExperience')}<br /><br /></h2>

			<hr class="mt-1 mb-2" />

			{#each work_experiences as job, index (index)}
				<!-- The PDF export moves a role a page break splits onto the next page
				     when that costs nothing (server/profile/page-breaks.ts). -->
				<div class="mb-[-10px]" data-keep-whole>
					<!-- Joined, so a role with no place prints no empty "| |" between
					     the bars. -->
					<div class="mb-1 text-xs font-bold">
						{[
							job.name,
							rolePlace(job, locale, { hideRemotePlace: hidesRemotePlace(toggles) }),
							job.position,
							formatDateRangeCompact(job.start_date, job.end_date, presentLabel)
						]
							.filter(Boolean)
							.join(' | ')}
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
							<!-- On screen the bullets get 2px of the sheet's right padding
							     (-mr-0.5). A bullet written to fill exactly one line of the PDF
							     can fit with a fraction of a pixel to spare, and another
							     browser, or the wide-screen zoom (ResumeScreenScale), rounds
							     the text a hair wider and wraps it. Firefox did that at
							     zoom 1.2 with 0.4px of slack. Print keeps the exact column. -->
							<ul
								class="-mr-0.5 ml-3 list-disc print:mr-0 print:ml-[18px] print:[&>li]:[text-indent:-6px]"
							>
								{#each filteredHighlights as highlight, index (index)}
									<li>{highlight.description}</li>
								{/each}
							</ul>
						{/if}
					{/if}
					<br />
				</div>
			{/each}
		</section>
	{/if}

	<!-- Skills -->
	{#if skillGroups.length > 0}
		<section class="my-4 mb-[-20px] break-inside-avoid">
			<h2 class="text-sm font-bold">{heading('skills')}</h2>

			<hr class="mt-1 mb-2" />

			<ul class="ml-3 list-disc print:ml-[18px] print:[&>li]:[text-indent:-6px]">
				{#each skillGroups as skillGroup, index (index)}
					<li>
						<span class="mr-1 font-bold">{skillGroup.name}:</span>
						<span class="text-xs">
							{skillGroup.skills.map((s: { name: string | null }) => s.name ?? '').join(' | ')}
						</span>
					</li>
				{/each}
			</ul>
			<br />
		</section>
	{/if}

	<!-- Side Projects -->
	{#if filterOnTags(profile.side_projects, OVERRIDE_ENTITIES.sideProject).length > 0}
		<section class="my-4 break-inside-avoid">
			<h2 class="h-5 text-sm font-bold">{heading('sideProjects')}<br /><br /></h2>

			<hr class="mt-1 mb-2" />

			{#each filterOnTags(profile.side_projects, OVERRIDE_ENTITIES.sideProject) as project, index (index)}
				<div class="mb-3">
					<div class="mb-0 text-xs font-bold">
						{project.name}{#if project.project_role}{` | ${project.project_role}`}{/if} | {formatDateRangeCompact(
							project.start_date,
							project.end_date,
							presentLabel
						)}
					</div>

					<div>
						<ExternalLink
							href={project.url}
							target="_blank"
							class="whitespace-nowrap underline hover:text-slate-600"
						>
							{project.url}
						</ExternalLink>
					</div>

					<div class="mb-[-31px] text-xs">{project.summary}<br /><br /><br /></div>
				</div>
			{/each}
		</section>
	{/if}

	<!-- Education -->
	{#if filterOnTags(profile.educations, OVERRIDE_ENTITIES.education).length > 0}
		<section class="my-3 mb-[-45px] break-inside-avoid">
			<h2 class="h-5 text-sm font-bold">{heading('education')}<br /><br /></h2>

			<hr class="mt-1 mb-2" />

			{#each filterOnTags(profile.educations, OVERRIDE_ENTITIES.education) as education, index (index)}
				<div class="mb-2">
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
			<br /><br />
		</section>
	{/if}

	{#if certificates.length > 0}
		<!-- Certificates -->
		<section class="my-3 break-inside-avoid">
			<h2 class="h-5 text-sm font-bold">{heading('certificates')}<br /><br /></h2>

			<hr class="mt-1 mb-2" />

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
			<h2 class="h-5 text-sm font-bold">{heading('languages')}<br /><br /></h2>

			<hr class="mt-1 mb-2" />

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
			<h2 class="text-sm font-bold">{heading('nationality')}</h2>

			<hr class="mt-1 mb-2" />

			<div>
				{profile.nationality}
			</div>
		</section>
	{/if}

	{#if references.length > 0}
		<section class="mb-6">
			<h2 class="text-sm font-bold">{heading('references')}</h2>

			<hr class="mt-1 mb-2" />

			{#each references as reference, index (index)}
				<div class="mb-2">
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
			<p class="mt-2 font-semibold">{t('referencesOnRequest')}</p>
		</section>
	{/if}
</article>
