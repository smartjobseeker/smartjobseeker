<script lang="ts">
	/**
	 * The `showcase` portfolio layout: the standalone portfolio site's design,
	 * fed by the profile instead of a hand-written data file.
	 *
	 * Ported from that site's home page (a full-height header, the About me
	 * with the photo beside it, a band of quotes, a dark footer) and its
	 * `/portfolio` page (the career as cards), as one page. Its structure is
	 * still that site's; the look was redone on 2026-11-09 after a LinkedIn
	 * banner: condensed display type for the name and the section headings,
	 * flatter cards on thin rules, and optionally a code review drawn beside
	 * the header (`headerArt`: an agent trace or a code review). See
	 * planning/PORTFOLIO-SHOWCASE-LAYOUT.md in sjs-ops.
	 *
	 * No branding lives here. Colours come from the theme's palette as CSS
	 * custom properties (`paletteStyle`), images from its asset slots, and any
	 * wording the layout's own headings do not suit from its `titles`. Every
	 * one of those is a value; the theme never supplies markup.
	 *
	 * Contact details are not in `profile` at all. The load strips them and the
	 * "Get in touch" button fetches them past a Turnstile check; see
	 * server/profile/portfolio-contact.ts.
	 *
	 * A theme with `privateCv` splits the site in two (`page`): the public
	 * home page keeps the introduction, the quotes and Selected work, and the
	 * career goes on a CV page a portfolio share link opens. Without it the
	 * whole site is one page. A visitor who may open both gets a menu between
	 * them; see $lib/portfolio-themes.ts and server/profile/portfolio-key.ts.
	 */
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { faNewspaper } from '@fortawesome/free-solid-svg-icons';
	import {
		isHeaderArt,
		pageSections,
		paletteStyle,
		type PortfolioPage,
		type PortfolioSection,
		type PortfolioTheme
	} from '#lib/portfolio-themes.ts';
	import { assetUrl, templateFont } from '#lib/presentation-templates.ts';
	import { getProfilePhotoUrl } from '#lib/utils/profile-photo-url.ts';
	import type { PortfolioContactGate } from '#lib/server/profile/portfolio-contact.ts';
	import type { PortfolioBusiness } from '#lib/server/profile/portfolio-business.ts';
	import { careerView, siteLists } from '../site-lists';
	import { keySkillLines } from '../key-skills';
	import Card from './Card.svelte';
	import AboutBand from './AboutBand.svelte';
	import CareerCards from './CareerCards.svelte';
	import CvHeader from './CvHeader.svelte';
	import HeroHeader from './HeroHeader.svelte';
	import QuotesBand from './QuotesBand.svelte';
	import SelectedWorkGrid from './SelectedWorkGrid.svelte';
	import SiteFooter from './SiteFooter.svelte';
	import WorkStory from './WorkStory.svelte';
	import { workSlides, type WorkSlide } from './work-slides';
	import PortfolioNav from './PortfolioNav.svelte';
	import PortfolioSeo from '../PortfolioSeo.svelte';
	import SiteRootMeta from '../SiteRootMeta.svelte';
	import type { PortfolioSeoUrls } from '#lib/portfolio-seo.ts';
	import BlogTeaserList from '../BlogTeaserList.svelte';
	import type { PostLink, PostTeaser } from '#lib/server/posts/public.ts';
	import ContactButton from './ContactButton.svelte';
	import SchemeSwitcher from './SchemeSwitcher.svelte';
	import { ContactState } from './contact-state.svelte';
	import { loadSchemePreference, saveSchemePreference, type SchemePreference } from './scheme';
	import { BANDS, DEFAULT_TITLES, type Block } from './sections';
	import 'aos/dist/aos.css';

	interface Props {
		// The profile tree, loose for the reason PortfolioSite gives.
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		profile: any;
		theme: PortfolioTheme;
		versionId?: number | null;
		/** Null when the page carries the details itself, which a showcase never does. */
		contact: PortfolioContactGate | null;
		/** The company details the theme prints in its footer; null prints the name, title and place. */
		business?: PortfolioBusiness | null;
		/** A share link's token, which the contact endpoint asks for. */
		accessToken?: string | null;
		/** The whole site, or one of its two pages when the theme has a private CV page. */
		page?: PortfolioPage;
		/** Both pages' links, for a visitor who may open both; null shows no menu. */
		homeHref?: string | null;
		cvHref?: string | null;
		/** The page's absolute addresses; null on the private CV page, which is noindex. */
		seo?: PortfolioSeoUrls | null;
		/** The blog's featured and latest posts, for the Writing section; empty prints none. */
		posts?: PostTeaser[];
		/** The blog's address, with the visitor's query. */
		blogHref?: string | null;
		/** Each shown project's posts, keyed `role_project:<id>` / `side_project:<id>`. */
		projectPosts?: Record<string, PostLink[]>;
		/** What a link to a featured work's own page carries: the share token, the language. */
		workQuery?: string;
		/**
		 * One featured work's own page (the `work/[work]` route): the frame
		 * prints its story in place of the site's sections.
		 */
		work?: WorkSlide | null;
		/** Whether that page may be indexed; the load says, from how it was reached. */
		workIndexable?: boolean;
		/** From that page back to Selected work. */
		backHref?: string | null;
	}

	let {
		profile,
		theme,
		versionId = null,
		contact,
		business = null,
		accessToken = null,
		page = 'site',
		homeHref = null,
		cvHref = null,
		seo = null,
		posts = [],
		blogHref = null,
		projectPosts = {},
		workQuery = '',
		work = null,
		workIndexable = false,
		backHref = null
	}: Props = $props();

	const config = $derived(theme.config);
	const sections = $derived(pageSections(config, page));
	// Checked, not trusted: both fonts go into the root's `style` (see `templateFont`).
	const headingFont = $derived(templateFont(config.fonts?.heading, 'Noto Sans'));
	const headerArt = $derived(isHeaderArt(config.headerArt) ? config.headerArt : null);
	const bodyFont = $derived(templateFont(config.fonts?.body, 'Noto Sans'));

	const lists = $derived(siteLists(profile, versionId));
	const show = $derived(lists.show);
	// What the career prints in full and what it lists briefly; see site-lists.ts.
	const career = $derived(careerView(lists, config, new Date(), page));
	const slides = $derived(workSlides(lists.featured, show, lists.work));
	const workHref = (slide: WorkSlide) =>
		resolve('/p/[slug]/portfolio/work/[work]', { slug: String(profile.slug), work: slide.slug }) +
		workQuery;

	// The career card, and the two boxes beside the About me: Key skills from
	// the Skills (key-skills.ts), Services from its own highlight rows.
	const highlights = $derived(lists.highlights);
	const keySkills = $derived(keySkillLines(lists.skillCategories));
	const contactFor = $derived(lists.contactFor);

	const aboutParagraphs = $derived(
		String(profile.about_me_text ?? '')
			.split(/\n\s*\n/)
			.map((p) => p.trim())
			.filter(Boolean)
	);

	const photo = $derived(assetUrl(config.assets?.photo) ?? getProfilePhotoUrl(profile));

	function title(section: PortfolioSection): string {
		return config.titles?.[section]?.trim() || DEFAULT_TITLES[section];
	}

	function hasContent(section: PortfolioSection): boolean {
		switch (section) {
			case 'header':
				return true;
			case 'about':
				return aboutParagraphs.length > 0 || keySkills.length > 0 || contactFor.length > 0;
			case 'references':
				return lists.references.length > 0;
			case 'summary':
				return !!profile.summary;
			case 'highlights':
				return highlights.length > 0;
			case 'featured':
				return career.selectedWork;
			case 'work':
				return lists.work.length > 0;
			case 'projects':
				return career.fullProjects.length + career.briefProjects.length > 0;
			case 'sideProjects':
				return career.fullSideProjects.length + career.briefSideProjects.length > 0;
			case 'skills':
				return lists.skillCategories.length > 0;
			case 'education':
				return lists.educations.length > 0;
			case 'certificates':
				return lists.certificates.length > 0;
			case 'languages':
				return lists.languages.length > 0;
			default:
				return false;
		}
	}

	// Consecutive cards share one column, so a theme that puts the quotes band
	// between two careers gets two columns rather than a band inside one.
	const blocks = $derived.by(() => {
		const out: Block[] = [];
		for (const section of sections.filter(hasContent)) {
			const last = out[out.length - 1];
			if (BANDS.has(section)) out.push({ kind: 'band', section });
			else if (last?.kind === 'cards') last.sections.push(section);
			else out.push({ kind: 'cards', sections: [section] });
		}
		return out;
	});

	// --- Scheme -----------------------------------------------------------

	let chosen = $state<SchemePreference | null>(null);
	let system = $state<'light' | 'dark'>('light');
	const preference = $derived<SchemePreference>(chosen ?? config.colorScheme ?? 'auto');
	const actual = $derived(preference === 'auto' ? system : preference);

	function setScheme(next: SchemePreference) {
		chosen = next;
		saveSchemePreference(next);
	}

	// --- Contact ----------------------------------------------------------

	const contactState = $derived(
		contact?.available
			? new ContactState(`/p/${profile.slug}/portfolio/contact`, contact.siteKey, accessToken)
			: null
	);

	// The work and the quotes come after the About me's button, so the page
	// ends on one of its own, unless the About me is already the last thing.
	const closingContact = $derived.by(() => {
		// A work's own page prints none of the sections, so it always closes with the offer.
		if (work) return !!contactState;
		const last = blocks[blocks.length - 1];
		return !!contactState && !(last?.kind === 'band' && last.section === 'about');
	});

	// --- Animations and the "More info" button ---------------------------

	const aos = $derived<Record<string, string>>(config.animations ? { 'data-aos': 'fade' } : {});

	let moreInfo: HTMLElement | undefined = $state();

	/** The button fades out as it rises past the middle of the screen. */
	function fadeMoreInfo() {
		if (!moreInfo) return;
		const half = window.innerHeight / 2;
		const opacity = 0.7 - (half - moreInfo.getBoundingClientRect().top) / half;
		moreInfo.style.opacity = `${Math.max(0, Math.min(1, opacity))}`;
	}

	onMount(() => {
		if (config.schemeSwitcher) chosen = loadSchemePreference();

		const media = window.matchMedia('(prefers-color-scheme: dark)');
		system = media.matches ? 'dark' : 'light';
		const onSystem = (e: MediaQueryListEvent) => (system = e.matches ? 'dark' : 'light');
		media.addEventListener('change', onSystem);

		if (config.animations) {
			void import('aos').then(({ default: AOS }) =>
				AOS.init({ duration: 800, easing: 'ease-out', once: true, offset: 120 })
			);
		}

		addEventListener('scroll', fadeMoreInfo, { passive: true });
		return () => {
			media.removeEventListener('change', onSystem);
			removeEventListener('scroll', fadeMoreInfo);
		};
	});

	const metaTitle = $derived(
		[work?.name ?? null, profile.name, work ? null : page === 'cv' ? 'Full CV' : profile.title]
			.filter(Boolean)
			.join(' - ')
	);
	const metaDescription = $derived(
		work ? (work.summary ?? '') : (profile.headline ?? profile.summary ?? '')
	);
</script>

<svelte:head>
	<title>{metaTitle || 'Portfolio'}</title>
	{#if page === 'cv' || (work && !workIndexable)}
		<!-- The private page: the load sends X-Robots-Tag too, this is for crawlers that read only the HTML. -->
		<meta name="robots" content="noindex, nofollow" />
	{:else}
		{#if metaDescription}
			<meta name="description" content={metaDescription} />
			<meta property="og:description" content={metaDescription} />
		{/if}
		<meta property="og:type" content="website" />
		<meta property="og:title" content={metaTitle} />
	{/if}
	{#if config.assets?.favicon}
		<link rel="icon" href={assetUrl(config.assets.favicon)} />
	{/if}
</svelte:head>
{#if seo && page !== 'cv' && !work}
	<PortfolioSeo {profile} {config} urls={seo} />
{/if}
<SiteRootMeta siteUrl={config.siteUrl} slug={profile.slug} />

<div
	class="showcase"
	data-scheme={preference}
	style={paletteStyle(config)}
	style:--pf-heading-font={headingFont}
	style:--pf-body-font={bodyFont}
>
	{#if config.schemeSwitcher}
		<SchemeSwitcher {preference} {system} onchange={setScheme} />
	{/if}
	{#if page !== 'site' && homeHref && cvHref}
		<PortfolioNav {page} {homeHref} {cvHref} />
	{/if}

	<main class="flex h-full min-h-screen flex-col justify-between">
		<article class="flex flex-col items-center">
			{#if page === 'cv'}
				<!-- The CV page's own header: who this is, without the home page's introduction. -->
				<CvHeader {profile} {config} {contactState} scheme={actual} />
			{/if}
			{#if work}
				<WorkStory {work} {backHref} />
			{/if}
			<!-- A work's own page prints its story instead of the sections. -->
			{#each work ? [] : blocks as block, b (b)}
				{#if block.kind === 'band' && block.section === 'header'}
					<HeroHeader
						bind:moreInfo
						{profile}
						{config}
						{headerArt}
						{contactState}
						scheme={actual}
						hasMore={blocks.length > 1}
					/>
				{:else if block.kind === 'band' && block.section === 'about'}
					<AboutBand
						{profile}
						{config}
						{title}
						{aboutParagraphs}
						{photo}
						{keySkills}
						{contactFor}
						{contactState}
						scheme={actual}
						{aos}
					/>
				{:else if block.kind === 'band' && block.section === 'featured'}
					<SelectedWorkGrid
						{slides}
						title={title('featured')}
						hrefFor={workHref}
						{aos}
						moreHref={page === 'home' ? cvHref : null}
					/>
				{:else if block.kind === 'band' && block.section === 'references'}
					<QuotesBand {config} {lists} {title} {aos} />
				{:else if block.kind === 'cards'}
					<CareerCards
						sections={block.sections}
						{profile}
						{lists}
						{career}
						{title}
						{aos}
						{projectPosts}
						{blogHref}
					/>
				{/if}
			{/each}

			{#if posts.length && blogHref && page !== 'cv' && !work}
				<div class="w-full bg-(--pf-shade) transition-colors print:hidden">
					<div class="mx-auto flex max-w-[885px] flex-col gap-8 px-4 py-16 min-[40rem]:px-10">
						<Card title="Writing" icon={faNewspaper} {aos}>
							<div class="[&_a]:text-(--pf-accent-text)">
								<BlogTeaserList {posts} {blogHref} />
							</div>
						</Card>
					</div>
				</div>
			{/if}

			{#if closingContact && contactState}
				<section
					class="flex w-full justify-center bg-(--pf-surface) px-5 py-20 transition-colors min-[40rem]:px-10 min-[50rem]:py-28 print:hidden"
					aria-labelledby="pf-closing"
				>
					<div class="w-full max-w-[885px]">
						<h2
							{...aos}
							id="pf-closing"
							class="pf-display mb-10 text-[2.25rem] text-(--pf-strong) min-[50rem]:text-[3rem]"
						>
							Want to work together?
						</h2>
						<div {...aos} class="flex">
							<ContactButton
								state={contactState}
								intro={config.contactIntro}
								panelClass="bg-(--pf-surface-raised)"
								scheme={actual}
							/>
						</div>
					</div>
				</section>
			{/if}
		</article>

		<SiteFooter {profile} {config} {business} {aos} />
	</main>
</div>

<style>
	/*
	 * The palette arrives as `--pf-light-*` and `--pf-dark-*` on the root's
	 * inline style (see `paletteStyle`). These rules pick one set onto the
	 * names the markup uses: light by default, dark when the visitor or the
	 * theme chose it, and dark under "auto" when the system asks for it. The
	 * last is a media query, so it is right before any script has run.
	 */
	.showcase {
		--pf-text: var(--pf-light-text);
		--pf-text-on-dark: var(--pf-light-text-on-dark);
		--pf-highlight: var(--pf-light-highlight);
		--pf-shade: var(--pf-light-shade);
		--pf-line: var(--pf-light-line);
		--pf-surface: var(--pf-light-surface);
		--pf-surface-raised: var(--pf-light-surface-raised);
		--pf-bright: var(--pf-light-bright);
		--pf-bright-hover: var(--pf-light-bright-hover);
		--pf-dark-band: var(--pf-light-dark-band);
		--pf-footer: var(--pf-light-footer);
		--pf-marker: var(--pf-light-marker);
		/* Text in the accent, and the strongest text: on light, the accent itself and the body colour. */
		--pf-accent-text: var(--pf-bright);
		--pf-strong: var(--pf-text);
		--pf-hero-edge: color-mix(in srgb, var(--pf-surface) 93%, var(--pf-bright));
		--pf-hero-glow: 6%;
		--pf-error: #9a0909;
		--pf-glass-light: rgba(255, 255, 255, 0.3);
		--pf-glass: rgba(255, 255, 255, 0.5);

		color-scheme: light;
		background: var(--pf-shade);
		color: var(--pf-text);
		font-family: var(--pf-body-font), 'Noto Sans', sans-serif;
		min-height: 100vh;
	}

	.showcase[data-scheme='dark'] {
		--pf-text: var(--pf-dark-text);
		--pf-text-on-dark: var(--pf-dark-text-on-dark);
		--pf-highlight: var(--pf-dark-highlight);
		--pf-shade: var(--pf-dark-shade);
		--pf-line: var(--pf-dark-line);
		--pf-surface: var(--pf-dark-surface);
		--pf-surface-raised: var(--pf-dark-surface-raised);
		--pf-bright: var(--pf-dark-bright);
		--pf-bright-hover: var(--pf-dark-bright-hover);
		--pf-dark-band: var(--pf-dark-dark-band);
		--pf-footer: var(--pf-dark-footer);
		--pf-marker: var(--pf-dark-marker);
		/* On dark, the button colour is too dim for text: the hover colour reads. */
		--pf-accent-text: var(--pf-bright-hover);
		--pf-strong: var(--pf-highlight);
		--pf-hero-edge: color-mix(in srgb, var(--pf-surface) 62%, #000);
		--pf-hero-glow: 14%;
		--pf-error: #ff4d4d;
		--pf-glass-light: rgba(255, 255, 255, 0.1);
		--pf-glass: rgba(255, 255, 255, 0.2);

		color-scheme: dark;
	}

	@media (prefers-color-scheme: dark) {
		.showcase[data-scheme='auto'] {
			--pf-text: var(--pf-dark-text);
			--pf-text-on-dark: var(--pf-dark-text-on-dark);
			--pf-highlight: var(--pf-dark-highlight);
			--pf-shade: var(--pf-dark-shade);
			--pf-line: var(--pf-dark-line);
			--pf-surface: var(--pf-dark-surface);
			--pf-surface-raised: var(--pf-dark-surface-raised);
			--pf-bright: var(--pf-dark-bright);
			--pf-bright-hover: var(--pf-dark-bright-hover);
			--pf-dark-band: var(--pf-dark-dark-band);
			--pf-footer: var(--pf-dark-footer);
			--pf-marker: var(--pf-dark-marker);
			--pf-accent-text: var(--pf-bright-hover);
			--pf-strong: var(--pf-highlight);
			--pf-hero-edge: color-mix(in srgb, var(--pf-surface) 62%, #000);
			--pf-hero-glow: 14%;
			--pf-error: #ff4d4d;
			--pf-glass-light: rgba(255, 255, 255, 0.1);
			--pf-glass: rgba(255, 255, 255, 0.2);

			color-scheme: dark;
		}
	}

	/*
	 * Derived once from whichever palette is active. A custom property resolves
	 * on the element it is used on, so these follow the scheme blocks above.
	 */
	.showcase {
		--pf-muted: color-mix(in srgb, var(--pf-text) 72%, var(--pf-surface));
		--pf-band-accent: color-mix(in srgb, var(--pf-text-on-dark) 62%, var(--pf-bright-hover));
		/* The picture beside the header: two of the accents, and three mixes toward the page. */
		--pf-art-0: var(--pf-bright);
		--pf-art-1: color-mix(in srgb, var(--pf-bright) 55%, var(--pf-surface));
		--pf-art-2: var(--pf-bright-hover);
		--pf-art-3: color-mix(in srgb, var(--pf-text) 35%, var(--pf-surface));
		--pf-art-4: color-mix(in srgb, var(--pf-bright-hover) 55%, var(--pf-text));
		--pf-art-rule: var(--pf-accent-text);
	}

	.showcase :global(h1),
	.showcase :global(h2),
	.showcase :global(h3),
	.showcase :global(h4),
	.showcase :global(h5) {
		font-family: var(--pf-heading-font), 'Noto Sans', sans-serif;
	}

	.showcase :global(strong) {
		font-weight: 600;
	}

	/*
	 * Display type: bold and narrow where the heading font has a width axis
	 * (Instrument Sans does), plain bold where it has not.
	 */
	.showcase :global(.pf-display) {
		font-weight: 700;
		font-stretch: 78%;
		letter-spacing: -0.02em;
		line-height: 0.95;
	}

	.showcase :global(.pf-subhead) {
		font-size: 1.75rem;
		font-weight: 650;
		font-stretch: 86%;
		letter-spacing: -0.01em;
		line-height: 1.1;
	}

	@media print {
		.showcase {
			background: none;
		}
	}
</style>
