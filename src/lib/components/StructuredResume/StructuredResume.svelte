<script lang="ts">
	import { page } from '$app/state';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import {
		faEnvelope,
		faGlobe,
		faLink,
		faLocationDot,
		faPhone
	} from '@fortawesome/free-solid-svg-icons';
	import { faGithub, faLinkedin } from '@fortawesome/free-brands-svg-icons';
	import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
	import { formatCertificateYears, formatDateRangeCompact } from '#lib/tools/date-utils.ts';
	import { createProfileFilter } from '../ProfileDisplay/profile-filter';
	import type { VersionObj } from '../ProfileDisplay/profile-filter';
	import {
		CONTACT_ENTITY,
		isContactHidden,
		printedOtherProfiles
	} from '#lib/resume-contact-fields.ts';
	import { OVERRIDE_ENTITIES } from '#lib/version-overrides.ts';
	import { getDocumentEditing } from '#lib/components/document-editing.ts';
	import { assetUrl, documentSections, type ResumeTemplateConfig } from '#lib/resume-templates.ts';
	import { templateColour, templateFont } from '#lib/presentation-templates.ts';
	import { templateLabel } from '#lib/resume-template-labels.ts';
	import {
		roleProjectSummary,
		roleProjectLine,
		type DocumentRoleProject
	} from '#lib/document-role-projects.ts';
	import { resumeDocumentDescription, resumeDocumentTitle } from '#lib/resume-head.ts';
	import { headlineWithPlace, hidesRemotePlace } from '#lib/work-mode.ts';

	interface WorkExperience {
		name: string | null;
		location: string | null;
		work_mode?: string | null;
		position: string | null;
		start_date: string | null;
		end_date?: string | null;
		headline?: string | null;
		tags: string[] | unknown;
		work_experience_achievements?: Array<{ description: string | null; tags: string[] | unknown }>;
		work_experience_technologies?: Array<{ name: string | null }>;
		work_experience_projects?: DocumentRoleProject[];
	}
	interface SkillCategory {
		name: string | null;
		tags?: string[] | unknown;
		tech_skills: Array<{ name: string | null }>;
	}
	interface Education {
		area: string | null;
		study_type: string | null;
		institution: string | null;
		location: string | null;
		tags?: string[] | unknown;
	}
	interface Certificate {
		name: string | null;
		issuer: string | null;
		date: string | null;
		expiry_date?: string | null;
		tags?: string[] | unknown;
	}
	interface Reference {
		author: string | null;
		author_position: string | null;
		text: string | null;
	}
	interface SideProject {
		name: string | null;
		project_role?: string | null;
		url: string | null;
		start_date: string | null;
		end_date?: string | null;
		summary: string | null;
		tags?: string[] | unknown;
	}
	interface Profile {
		name: string | null;
		title: string | null;
		subtitle: string | null;
		email_address: string | null;
		phone_number: string | null;
		location: string | null;
		location_timezone?: string | null;
		personal_website: string | null;
		linkedin_profile: string | null;
		github_profile: string | null;
		/** jsonb, read through `printedOtherProfiles`. */
		other_profiles?: unknown;
		summary: string | null;
		work_experiences: WorkExperience[];
		educations: Education[];
		certificates?: Certificate[];
		references?: Reference[];
		side_projects?: SideProject[];
		tech_skill_categories: SkillCategory[];
		profile_versions: VersionObj[];
	}

	interface Props {
		profile: Profile;
		config: ResumeTemplateConfig;
		type?: string | null;
		versionId?: number | null;
		/** Render locale for template chrome (section headings, "Present"). */
		locale?: string | null;
	}
	let { profile, config, type = null, versionId = null, locale = null }: Props = $props();

	// Only on the page that edits the document; undefined wherever it is shown.
	const edit = getDocumentEditing();

	// --- template config → local branding values ---
	// Everything that reads the props is derived from them, so the document
	// renders whatever profile and template it is given rather than the first.
	// Checked, not trusted: an imported config holds whatever its archive said,
	// and these three go into the `style` attribute below.
	const accent = $derived(templateColour(config.accent, '#ffd400'));
	const headingFont = $derived(templateFont(config.fonts?.heading, 'Poppins'));
	const bodyFont = $derived(templateFont(config.fonts?.body, 'Carlito'));
	const A = $derived(config.assets ?? {});
	const badgeUrl = $derived(assetUrl(A.badge));
	const screenBgUrl = $derived(assetUrl(A.screenBackground));
	const printBgUrl = $derived(assetUrl(A.printBackground));
	const footerUrl = $derived(assetUrl(A.footer));
	const dividerUrl = $derived(assetUrl(A.divider));
	const appendLocation = $derived(config.rules?.appendLocationToHeadline ?? false);
	// The optional parts this template prints, read the way tailoring and
	// coverage read them, so neither weighs a part the page leaves out.
	const sections = $derived(documentSections({ config }));

	const rootStyle = $derived(
		[
			`--accent:${accent}`,
			`--heading-font:${headingFont}`,
			`--body-font:${bodyFont}`,
			screenBgUrl ? `--screen-bg:url('${screenBgUrl}')` : ''
		]
			.filter(Boolean)
			.join(';')
	);

	const versionFromUrl = $derived(page.url.searchParams.get('version') || '');
	const { filterOnTags, filterReferences, filterSkillCategories, toggles } = $derived(
		createProfileFilter(profile.profile_versions, type, versionId, versionFromUrl, edit?.decide)
	);

	const skills = $derived(filterSkillCategories(profile.tech_skill_categories ?? []));
	const work = $derived(
		filterOnTags(profile.work_experiences ?? [], OVERRIDE_ENTITIES.workExperience)
	);
	const education = $derived(filterOnTags(profile.educations ?? [], OVERRIDE_ENTITIES.education));
	// Their own tags only, as in the default layout: tailoring decides nothing
	// about a certificate, so there is no override entity to pass.
	const certificates = $derived(filterOnTags(profile.certificates ?? []));
	// The same rule as the default layout: on the CV, off the resume, unless
	// this document's version says otherwise about one (see REFERENCE_TAGS).
	// Before 2026-10-05 this renderer had no references section, so a branded
	// document could not carry one even for a job that asked for them.
	const references = $derived(filterReferences(profile.references ?? []));
	// Only on a template that prints them. Until 2026-10-11 this renderer had no
	// projects section at all, so a template could not carry one.
	const projects = $derived(
		sections.sideProjects
			? filterOnTags(profile.side_projects ?? [], OVERRIDE_ENTITIES.sideProject)
			: []
	);

	// Work-experience lead line. The stored headline holds only the base text;
	// when the template opts in, where the role was done is appended ("… in
	// {location}.", or "…, remote for {company} in {location}." for a remote
	// role: see headlineWithPlace).
	function lead(job: WorkExperience): string {
		const base = (job.headline ?? '').trim();
		if (!base) return '';
		if (appendLocation)
			return headlineWithPlace(base, job, locale, { hideRemotePlace: hidesRemotePlace(toggles) });
		return base.endsWith('.') ? base : base + '.';
	}
	function tech(job: WorkExperience) {
		if (!sections.technologies) return [];
		return filterOnTags(
			job.work_experience_technologies ?? [],
			OVERRIDE_ENTITIES.technology
		).filter((t) => t.name);
	}
	// A role's projects, under the role, on a template that prints them.
	function roleProjects(job: WorkExperience): DocumentRoleProject[] {
		if (!sections.roleProjects) return [];
		return filterOnTags(job.work_experience_projects ?? [], OVERRIDE_ENTITIES.roleProject);
	}
	function eduLine(e: Education): string {
		const head = [e.area, e.study_type].filter(Boolean).join(', ');
		const tail = [e.institution, e.location].filter(Boolean).join(', ');
		return [head, tail].filter(Boolean).join(' – ');
	}
	// Education's shape, one line each.
	function certLine(c: Certificate): string {
		const tail = [c.issuer, formatCertificateYears(c.date, c.expiry_date)]
			.filter(Boolean)
			.join(', ');
		return [c.name, tail].filter(Boolean).join(' – ');
	}
	// "Eva Bakker, Co-founder of Tulip Labs": the way the References page and
	// the default layout name a referee.
	function refLine(r: Reference): string {
		return [r.author, r.author_position].filter(Boolean).join(', ');
	}

	const contactLocation = $derived(
		[profile.location, profile.location_timezone ? `(${profile.location_timezone})` : '']
			.filter(Boolean)
			.join(' ')
	);

	// Template-level contact overrides (brand contact points, e.g. a consultancy
	// email) replace the profile's own value; the profile value is the fallback.
	const contactOverrides = $derived(config.contact ?? {});
	const contactText = (key: string, fallback: string | null) => contactOverrides[key] ?? fallback;

	const contacts = $derived(
		[
			{ icon: 'mail', key: 'email', text: contactText('email', profile.email_address) },
			{ icon: 'phone', key: 'phone', text: contactText('phone', profile.phone_number) },
			{ icon: 'pin', key: 'location', text: contactText('location', contactLocation || null) },
			{ icon: 'globe', key: 'website', text: contactText('website', profile.personal_website) },
			{
				icon: 'linkedin',
				key: 'linkedin',
				text: contactText('linkedin', profile.linkedin_profile)
			},
			{ icon: 'github', key: 'github', text: contactText('github', profile.github_profile) },
			...printedOtherProfiles(profile.other_profiles, toggles, type, edit?.decide).map(
				({ id, url }) => ({
					icon: 'link',
					key: `other:${id}`,
					text: url
				})
			)
		].filter(
			(c) => !!c.text && (edit?.decide(CONTACT_ENTITY, c.key) ?? !isContactHidden(c.key, toggles))
		)
	);

	// Share-link preview (LinkedIn, Slack, WhatsApp) is built from these two.
	const headTitle = $derived(resumeDocumentTitle(profile));
	const headDescription = $derived(resumeDocumentDescription(profile));
</script>

<svelte:head>
	{#if !edit}
		<title>{headTitle}</title>
		<meta name="description" content={headDescription} />
		<meta property="og:title" content={headTitle} />
		<meta property="og:description" content={headDescription} />
	{/if}
</svelte:head>
{#snippet icon(name: string)}
	{@const def = (
		{
			mail: faEnvelope,
			phone: faPhone,
			pin: faLocationDot,
			globe: faGlobe,
			linkedin: faLinkedin,
			github: faGithub,
			link: faLink
		} as Record<string, IconDefinition>
	)[name]}
	{#if def}<FontAwesomeIcon icon={def} />{/if}
{/snippet}

<!-- A line of names, each one its own switch. Only where the document is edited. -->
{#snippet names(list: Array<{ name: string | null }>, entity: string)}
	{#each list as entry, ni (ni)}{ni > 0 ? ', ' : ''}<span {...edit?.item(entity, entry)}>
			{entry.name}
		</span>{/each}
{/snippet}

<div class="resume" style={rootStyle}>
	<!-- Background layers. An <img> (not a CSS background) is used for print
       because a fixed <img> reliably repeats on every printed page in Chrome,
       whereas a fixed CSS background does not. Screen tiles the decorative
       background; print uses the full (decoration + footer) image so the bar
       sits at the bottom of every page. -->
	<div class="bg">
		{#if printBgUrl}<img class="bg-print" src={printBgUrl} alt="" />{/if}
	</div>
	<table class="page">
		<thead>
			<tr>
				<td class="badge-cell">
					{#if badgeUrl}<img class="badge" src={badgeUrl} alt="" />{/if}
				</td>
			</tr>
		</thead>
		<tfoot>
			<tr>
				<td class="footer-cell">
					{#if footerUrl}<img class="footer" src={footerUrl} alt="" />{/if}
				</td>
			</tr>
		</tfoot>
		<tbody>
			<tr>
				<td>
					<!-- An anonymous document has no name to lead with (server/profile/
					     anonymity.ts), so the title takes its place rather than leaving
					     the heading empty. -->
					<h1 {...profile.name ? undefined : edit?.wording('profile', profile, 'title')}>
						{profile.name || profile.title}
					</h1>
					{#if profile.name && (profile.title || edit?.offers('profile', profile, 'title'))}
						<div class="subtitle" {...edit?.wording('profile', profile, 'title')}>
							{profile.title}
						</div>
					{/if}
					{#if dividerUrl}<div class="wave"><img src={dividerUrl} alt="" /></div>{/if}

					{#if profile.summary || edit?.offers('profile', profile, 'summary')}
						<p class="summary" {...edit?.wording('profile', profile, 'summary')}>
							{profile.summary}
						</p>
					{/if}

					{#if skills.length > 0}
						<h2>{templateLabel('skills', locale)}</h2>
						<div class="skills">
							{#each skills as cat, ci (ci)}
								<div class="skill" {...edit?.group(OVERRIDE_ENTITIES.skillCategory, cat)}>
									<h3 {...edit?.item(OVERRIDE_ENTITIES.skillCategory, cat)}>{cat.name}</h3>
									<p>
										{#if edit}
											{@render names(
												cat.tech_skills.filter((s) => s.name),
												OVERRIDE_ENTITIES.skill
											)}
											{@render edit.skillsEnd?.(cat)}
										{:else}
											{cat.tech_skills
												.map((s) => s.name ?? '')
												.filter(Boolean)
												.join(', ')}
										{/if}
									</p>
								</div>
							{/each}
						</div>
						{@render edit?.afterSkills?.()}
					{/if}

					<div class="exp">
						<aside class="sidebar">
							{#if contacts.length > 0}
								<div class="block">
									<h2
										{...edit?.section(
											CONTACT_ENTITY,
											contacts.map((c) => ({ id: c.key }))
										)}
									>
										{templateLabel('contactDetails', locale)}
									</h2>
									{#each contacts as c (c.key)}
										<div class="contact-row" {...edit?.item(CONTACT_ENTITY, { id: c.key })}>
											<span class="ci">{@render icon(c.icon)}</span>
											<span>{c.text}</span>
										</div>
									{/each}
								</div>
							{/if}
							{#if education.length > 0}
								<div class="block" {...edit?.section(OVERRIDE_ENTITIES.education, education)}>
									<h2>{templateLabel('education', locale)}</h2>
									{#each education as e, ei (ei)}
										<div class="edu-item" {...edit?.item(OVERRIDE_ENTITIES.education, e)}>
											<span class="tl"><span class="ydot"></span><span class="tline"></span></span>
											<p>{eduLine(e)}</p>
										</div>
									{/each}
								</div>
							{/if}
							{#if certificates.length > 0}
								<div class="block">
									<h2>{templateLabel('certificates', locale)}</h2>
									{#each certificates as c, ci (ci)}
										<div class="edu-item">
											<span class="tl"><span class="ydot"></span><span class="tline"></span></span>
											<p>{certLine(c)}</p>
										</div>
									{/each}
								</div>
							{/if}
						</aside>

						{#if work.length > 0}
							<h2>{templateLabel('workExperience', locale)}</h2>
							{#each work as job, i (i)}
								{@const achievements = filterOnTags(
									job.work_experience_achievements ?? [],
									OVERRIDE_ENTITIES.achievement
								)}
								{@const techLine = tech(job)}
								<!-- The PDF export moves a role a page break splits onto the next
								     page when that costs nothing (server/profile/page-breaks.ts). -->
								<div
									class="job"
									data-keep-whole
									{...edit?.group(OVERRIDE_ENTITIES.workExperience, job)}
								>
									<div class="job-meta">
										<div
											class="job-title"
											{...edit?.wording(OVERRIDE_ENTITIES.workExperience, job, 'position')}
										>
											{job.position}
										</div>
										<div class="job-co" {...edit?.item(OVERRIDE_ENTITIES.workExperience, job)}>
											{job.name}
										</div>
										<div class="job-date">
											{formatDateRangeCompact(
												job.start_date,
												job.end_date,
												templateLabel('present', locale)
											)}
										</div>
									</div>
									<div class="job-body">
										{#if lead(job)}<p class="lead">{lead(job)}</p>{/if}
										{#if achievements.length > 0}
											<ul>
												{#each achievements as a, ai (ai)}
													<li {...edit?.item(OVERRIDE_ENTITIES.achievement, a)}>{a.description}</li>
												{/each}
											</ul>
										{/if}
										{#if techLine.length > 0}
											<p class="tech">
												<span class="tech-label">TECH:</span>
												{#if edit}
													{@render names(techLine, OVERRIDE_ENTITIES.technology)}
												{:else}
													{techLine.map((t) => t.name).join(', ')}
												{/if}
											</p>
										{/if}
										{#each roleProjects(job) as project, rpi (rpi)}
											{@const summary = roleProjectSummary(project)}
											<div
												class="role-project"
												{...edit?.item(OVERRIDE_ENTITIES.roleProject, project)}
											>
												<h3>{roleProjectLine(project, templateLabel('present', locale))}</h3>
												{#if summary}<p>{summary}</p>{/if}
											</div>
										{/each}
									</div>
								</div>
								{#if i < work.length - 1}<hr class="jdiv" />{/if}
							{/each}
						{/if}
					</div>

					<!-- Laid out as a role is, the project in the role's place: what the
					     default layout prints of one, in this template's dress. -->
					{#if projects.length > 0}
						<div class="projects" {...edit?.section(OVERRIDE_ENTITIES.sideProject, projects)}>
							<h2>{templateLabel('sideProjects', locale)}</h2>
							{#each projects as project, pi (pi)}
								{@const dates = formatDateRangeCompact(
									project.start_date,
									project.end_date,
									templateLabel('present', locale)
								)}
								<div class="job" {...edit?.item(OVERRIDE_ENTITIES.sideProject, project)}>
									<div class="job-meta">
										<div class="job-title">{project.name}</div>
										{#if project.project_role}<div class="job-co">{project.project_role}</div>{/if}
										{#if dates}<div class="job-date">{dates}</div>{/if}
									</div>
									<div class="job-body">
										{#if project.summary}<p class="lead">{project.summary}</p>{/if}
										{#if project.url}<p class="link">{project.url}</p>{/if}
									</div>
								</div>
								{#if pi < projects.length - 1}<hr class="jdiv" />{/if}
							{/each}
						</div>
					{/if}

					{#if references.length > 0}
						<div class="refs" {...edit?.section(OVERRIDE_ENTITIES.reference, references)}>
							<h2>{templateLabel('references', locale)}</h2>
							{#each references as r, ri (ri)}
								<div class="ref" {...edit?.item(OVERRIDE_ENTITIES.reference, r)}>
									<h3>{refLine(r)}</h3>
									{#if r.text}<p>“{r.text}”</p>{/if}
								</div>
							{/each}
							<!-- The referees' own email and phone stay off the page: the
							     reader asks for them. -->
							<p class="ref-note">{templateLabel('referencesOnRequest', locale)}</p>
						</div>
					{/if}
				</td>
			</tr>
		</tbody>
	</table>
</div>

<style>
	/* Bundled open fonts (generic, not template-specific); a template's config
     picks families by name via --heading-font / --body-font. */
	@font-face {
		font-family: 'Poppins';
		font-style: normal;
		font-weight: 800;
		font-display: block;
		src: url('/fonts/poppins-extrabold.woff2') format('woff2');
	}
	@font-face {
		font-family: 'Carlito';
		font-style: normal;
		font-weight: 400;
		font-display: block;
		src: url('/fonts/carlito-regular.woff2') format('woff2');
	}
	@font-face {
		font-family: 'Carlito';
		font-style: normal;
		font-weight: 700;
		font-display: block;
		src: url('/fonts/carlito-bold.woff2') format('woff2');
	}

	/* White canvas (dark-mode safe) on <html>; body stays transparent so it
     doesn't paint over the background layer below. On the document's own page
     only: the app draws this too, and its stylesheet stays loaded after. */
	:global(html:has(.document-page)) {
		background: #fff !important;
		margin: 0;
	}
	:global(html:has(.document-page) body) {
		background: transparent !important;
		margin: 0;
	}

	.resume {
		position: relative;
		font-family: var(--body-font, 'Carlito'), 'Calibri', sans-serif;
		color: #3a3a3a;
		font-size: 9.1pt;
		line-height: 1.45;
		letter-spacing: 0.2px;
		-webkit-print-color-adjust: exact;
		print-color-adjust: exact;
	}
	.resume * {
		box-sizing: border-box;
	}

	/* Screen background: tile the (A4) decorative image down the sheet at true
     scale — every A4-height repeats the same pattern the PDF paints per page. */
	.bg {
		position: absolute;
		inset: 0;
		z-index: 0;
		overflow: hidden;
		background-image: var(--screen-bg, none);
		background-repeat: repeat-y;
		background-position: top center;
		background-size: 100% auto;
	}
	.bg img {
		width: 100%;
	}
	.bg-print {
		display: none;
		height: 100%;
	}

	/* thead badge repeats on every printed page; tfoot holds the footer bar on
     screen (once, at the sheet bottom). Both reserve space so content clears
     the badge/footer. */
	.page {
		position: relative;
		z-index: 1;
		width: 100%;
		border-collapse: collapse;
	}
	.badge-cell {
		padding: 0 0 10mm;
		text-align: center;
	}
	.badge {
		height: 21mm;
		display: block;
		margin: 0 auto;
	}
	.footer-cell {
		height: 23mm;
		padding: 0;
		vertical-align: bottom;
	}
	.footer {
		width: 100%;
		display: block;
	}
	tbody td {
		padding: 0 15mm;
		vertical-align: top;
	}

	h1 {
		font-family: var(--heading-font, 'Poppins'), sans-serif;
		font-weight: 800;
		font-size: 31pt;
		color: #111;
		letter-spacing: -0.5px;
		line-height: 1;
		margin: 0;
	}
	.subtitle {
		font-weight: 700;
		font-size: 12pt;
		color: #111;
		margin-top: 2px;
		letter-spacing: 0.5px;
	}
	.wave {
		margin: 5px 0 12px;
	}
	.wave img {
		width: 48mm;
		height: 2.4mm;
		object-fit: fill;
	}
	.summary {
		margin-bottom: 18px;
		text-align: left;
	}
	h2 {
		font-weight: 700;
		font-size: 14pt;
		color: #111;
		margin: 0 0 9px;
	}
	.skills {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px 30px;
		margin-bottom: 20px;
	}
	.skill h3 {
		font-weight: 700;
		font-size: 9.9pt;
		color: #111;
		margin: 0 0 1px;
	}
	.skill p {
		font-size: 9.1pt;
		color: #444;
		margin: 0;
	}
	.exp {
		overflow: hidden;
	}
	.sidebar {
		float: right;
		width: 33%;
		padding-left: 20px;
	}
	.sidebar .block {
		margin-bottom: 15px;
	}
	.contact-row {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-bottom: 9px;
		font-size: 9.1pt;
	}
	.ci {
		flex: 0 0 16px;
		width: 16px;
		color: #141414;
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}
	.ci :global(svg) {
		width: 14px;
		height: 14px;
	}
	.edu-item {
		display: flex;
		gap: 11px;
		align-items: stretch;
		min-height: 15mm;
	}
	.tl {
		flex: 0 0 10px;
		display: flex;
		flex-direction: column;
		align-items: center;
	}
	.ydot {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--accent, #ffd400);
		margin-top: 2px;
		flex: 0 0 auto;
	}
	.tline {
		width: 1.5px;
		flex: 1 1 auto;
		background: #dcdcdc;
		margin-top: 3px;
	}
	.edu-item p {
		font-size: 9.1pt;
		margin: 0;
	}
	.job {
		display: flex;
		gap: 16px;
	}
	.job-meta {
		flex: 0 0 118px;
	}
	.job-title {
		font-weight: 700;
		font-size: 9.7pt;
		color: #111;
		line-height: 1.2;
	}
	.job-co {
		font-weight: 400;
		color: #444;
		margin-top: 1px;
	}
	.job-date {
		font-weight: 700;
		font-size: 9.1pt;
		color: #111;
		margin-top: 8px;
	}
	.job-body .lead {
		margin-bottom: 4px;
	}
	.job-body ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.job-body li {
		position: relative;
		padding-left: 14px;
		margin-bottom: 3px;
	}
	.job-body li::before {
		content: '';
		position: absolute;
		left: 0;
		top: 5px;
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: #555;
	}
	/* The TECH line never opens a page on its own, or in pieces: when it does not
	   fit, the role's last bullet goes over with it. On a branded CV of
	   2026-11-03 it stood alone at the top of page 3. Moving the whole role
	   (page-breaks.ts) would have emptied most of page 2, so this is the fix. */
	.tech {
		margin-top: 5px;
		font-size: 8.5pt;
		color: #3a3a3a;
		break-before: avoid;
		break-inside: avoid;
	}
	.tech-label {
		font-weight: 700;
		color: #111;
	}
	/* A role's project, inside the role's body: its line in the weight of a job
	   title, then its summary. Kept whole, so no page ends on its line alone. */
	.role-project {
		margin-top: 7px;
		break-inside: avoid;
	}
	.role-project h3 {
		margin: 0 0 2px;
		font-size: 9.1pt;
		font-weight: 700;
		color: #111;
	}
	.role-project p {
		margin: 0 0 3px;
		white-space: pre-line;
	}
	.jdiv {
		border: 0;
		border-top: 1px solid #d9d9d9;
		margin: 13px 0;
		clear: both;
	}
	/* Full width under the work history, like the references. A project is
     kept whole; the heading may end a page only with the first one under it. */
	.projects {
		margin-top: 18px;
		clear: both;
	}
	.projects h2 {
		break-after: avoid;
	}
	.projects .job {
		break-inside: avoid;
	}
	.link {
		margin: 2px 0 0;
		font-size: 8.5pt;
		color: #555;
		overflow-wrap: anywhere;
	}
	/* Full width under the work history, kept whole so the heading never ends
     a page without the quotes it introduces. */
	.refs {
		margin-top: 18px;
		break-inside: avoid;
	}
	.ref {
		margin-bottom: 8px;
	}
	.ref h3 {
		font-weight: 700;
		font-size: 9.9pt;
		color: #111;
		margin: 0 0 1px;
	}
	.ref p {
		font-style: italic;
		margin: 0;
	}
	.ref-note {
		font-size: 8.5pt;
		margin: 2px 0 0;
	}

	/* Media overrides last so they win over the base rules above. */
	@media screen {
		:global(html:has(.document-page)) {
			background: #e9e9ec !important;
		}
		.resume {
			max-width: 210mm;
			min-height: 297mm;
			margin: 24px auto;
			overflow: hidden;
			box-shadow: 0 6px 24px rgba(0, 0, 0, 0.15);
		}
	}

	@media print {
		/* No `@page` rule here: it can't be Svelte-scoped and would leak onto the
       default renderer (same route bundle), zeroing its margins. Page size and
       the full-bleed zero margin are set on `page.pdf()` in generate-version-pdfs. */
		/* The fixed background layer renders a hair smaller than the sheet, leaving
       a white strip on the bottom and right. Extend the layer past those edges
       (top-left anchored) so the page clips the bleed. Keep `bottom` tiny: the
       footer bar sits at the image's bottom, so extra shift pushes it below the
       fold and clips it. `right` saturates ~2mm — Chrome clamps the fixed layer
       a sub-pixel short of the sheet, so a ~0.25mm residual is unreachable from
       CSS (would need a change to the page.pdf viewport/margins). */
		.bg {
			position: fixed;
			background-image: none;
			right: -3mm;
			bottom: -0.7mm;
		}
		.bg-print {
			display: block;
			height: 100%;
		}
		/* Badge meets the top edge with no visible seam. The asset's flat top is
       solid black to its first row; a hair of negative margin seats that black
       against the page edge, covering the ~0.4mm layout gap that would otherwise
       show as a white hairline. Only solid black is clipped — no logo is cut. */
		.badge {
			margin-top: -0.5mm;
		}
		.footer {
			display: none;
		}
	}
</style>
