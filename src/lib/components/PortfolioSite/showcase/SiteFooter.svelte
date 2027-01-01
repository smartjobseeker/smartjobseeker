<script lang="ts">
	/** The dark footer: whose site it is, their links elsewhere, and the small print. */
	import { resolve } from '$app/paths';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faGithub, faLinkedin } from '@fortawesome/free-brands-svg-icons';
	import { faLink } from '@fortawesome/free-solid-svg-icons';
	import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
	import { footerNoteParts, type PortfolioThemeConfig } from '#lib/portfolio-themes.ts';
	import { asOtherProfiles } from '#lib/other-profiles.ts';
	import { assetUrl } from '#lib/presentation-templates.ts';
	import type { PortfolioBusiness } from '#lib/server/profile/portfolio-business.ts';
	import ExternalLink from '#lib/components/ExternalLink.svelte';
	import ReportPageLink from '#lib/components/ReportPageLink.svelte';
	import type { Row } from '../site-lists';
	import { web } from './web-links';

	interface Props {
		profile: Row;
		config: PortfolioThemeConfig;
		/** The company details to print; null prints the name, title and place. */
		business: PortfolioBusiness | null;
		aos: Record<string, string>;
	}

	let { profile, config, business, aos }: Props = $props();

	const logo = $derived(assetUrl(config.assets?.logo));

	// No `personal_website`: that column is how a CV points at the applicant's
	// site, and this is the site.
	const footerLinks = $derived(
		(
			[
				[profile.linkedin_profile, faLinkedin, 'LinkedIn'],
				[profile.github_profile, faGithub, 'GitHub'],
				// One plain icon for every other site: their own come in any colour, and
				// a dark one disappears on this band.
				...asOtherProfiles(profile.other_profiles).map(({ name, url }) => [url, faLink, name])
			] as [string | null, IconDefinition, string][]
		)
			.map(([href, icon, label]) => [web(href), icon, label] as const)
			.filter((link): link is readonly [string, IconDefinition, string] => !!link[0])
	);

	const year = new Date().getFullYear();
</script>

<footer
	class="flex w-full flex-col items-center gap-2 bg-(--pf-footer) px-5 pt-16 text-(--pf-text-on-dark) transition-colors min-[40rem]:px-10"
	aria-labelledby="pf-footer"
>
	<div {...aos} class="flex w-full max-w-[885px] flex-col">
		<div class="mb-3 flex items-center gap-3">
			{#if logo}
				{#if config.logoTint}
					<div
						class="logo-tint on-band h-9 w-9 shrink-0"
						style:--pf-logo="url({logo})"
						aria-hidden="true"
					></div>
				{:else}
					<img src={logo} alt="" aria-hidden="true" class="h-9 w-9 shrink-0 object-contain" />
				{/if}
			{/if}
			<h4 class="pf-display text-[2rem]" id="pf-footer">{business?.name ?? profile.name}</h4>
		</div>
		<div class="flex w-full justify-between max-[350px]:flex-col max-[350px]:gap-4">
			<div class="text-sm/6">
				{#if business}
					{#if business.street}<div>{business.street}</div>{/if}
					{#if business.place}<div>{business.place}</div>{/if}
					{#if business.country}<div>{business.country}</div>{/if}
					{#if business.vatId || business.registration}
						<div class="mt-2">
							{#if business.vatId}<div>VAT ID: {business.vatId}</div>{/if}
							{#if business.registration}
								<div>{business.registrationLabel}: {business.registration}</div>
							{/if}
						</div>
					{/if}
				{:else}
					{#if profile.title}<div>{profile.title}</div>{/if}
					{#if profile.location}<div>{profile.location}</div>{/if}
				{/if}
			</div>
			{#if footerLinks.length}
				<ul class="flex flex-col gap-2 text-right text-sm max-[350px]:self-end">
					{#each footerLinks as [href, icon, label], index (index)}
						<li>
							<!-- eslint-disable svelte/no-navigation-without-resolve -- a profile URL the applicant typed in -->
							<a
								{href}
								target="_blank"
								rel="me noopener"
								title={label}
								class="flex items-center justify-end gap-2 text-nowrap transition hover:text-(--pf-band-accent) hover:underline focus:text-(--pf-band-accent)"
							>
								<FontAwesomeIcon {icon} class="w-3" />
								<span>{label}</span>
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						</li>
					{/each}
				</ul>
			{/if}
		</div>

		<div
			class="mt-8 mb-4 flex w-full text-xs opacity-70 max-[420px]:flex-col min-[420px]:justify-between"
		>
			<!-- Visitors here are counted by the host's own anonymous analytics, and
			     the rule for doing that without a banner is a link to where it is
			     explained. The site is the applicant's; the policy is the host's. -->
			<div>
				<span>Copyright © {year} {business?.name ?? profile.name}</span>
				·
				<a href={resolve('privacy')} class="underline hover:text-(--pf-band-accent)">Privacy</a>
				·
				<ReportPageLink class="underline hover:text-(--pf-band-accent)" />
			</div>
			{#if config.footerNote}
				{@const note = footerNoteParts(config.footerNote)}
				{@const href = web(config.footerNoteUrl)}
				<div class="max-[420px]:mt-2">
					{note.before}{#if href}<ExternalLink class="underline" {href} rel="noopener">
							{note.link}
						</ExternalLink>{:else}{note.link}{/if}{note.after}
				</div>
			{/if}
		</div>
	</div>
</footer>

<style>
	/* A one-colour logo painted in the scheme's own bright colour. */
	.logo-tint {
		background: var(--pf-bright);
		mask: var(--pf-logo) center / contain no-repeat;
		transition:
			transform 0.5s,
			filter 0.5s;
	}

	/* On the footer's dark band, in the band's own accent. */
	.logo-tint.on-band {
		background: var(--pf-band-accent);
	}

	.logo-tint:hover {
		transform: translate(-0.25rem, -0.25rem) scale(1.05);
		filter: brightness(1.25);
	}
</style>
