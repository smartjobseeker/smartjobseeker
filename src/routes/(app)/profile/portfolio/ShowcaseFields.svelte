<script lang="ts">
	// The fields of the design form that only the showcase layout has. They sit inside
	// ThemeDesignForm's form.
	import { PALETTE_ROLE_LABELS, PALETTE_ROLES, resolvePalette } from '#lib/portfolio-themes.ts';
	import type { Theme } from './theme-editor.svelte';

	let { theme }: { theme: Theme } = $props();
</script>

<input type="hidden" name="showcaseFields" value="1" />

<fieldset class="text-sm text-[var(--dash-text-secondary)]">
	<legend class="mb-1 text-sm font-medium text-[var(--dash-text)]"> Private CV page </legend>
	<label class="flex items-start gap-2">
		<input type="checkbox" name="privateCv" checked={!!theme.config.privateCv} class="mt-1" />
		<span>
			<span class="text-[var(--dash-text)]"> Keep the full CV on a private page </span>
			<span class="mt-0.5 block text-xs">
				The public page then shows your introduction, the quotes and Selected work, as cards. The
				rest of your career moves to a page search engines are told to skip and only your portfolio
				share links open. A link leaves a cookie, so whoever opened it finds the page again from a
				menu at the top.
			</span>
		</span>
	</label>
</fieldset>

<fieldset>
	<legend class="mb-1 text-sm font-medium text-[var(--dash-text)]">Palette</legend>
	<p class="mb-2 text-xs text-[var(--dash-text-secondary)]">
		One colour per role, for each scheme. Buttons and highlighted text follow the accent until you
		set them here.
	</p>
	<div class="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 gap-y-1 text-sm">
		<span></span>
		<span class="text-xs text-[var(--dash-text-secondary)]">Light</span>
		<span class="text-xs text-[var(--dash-text-secondary)]">Dark</span>
		{#each PALETTE_ROLES as role (role)}
			<span class="text-[var(--dash-text)]">{PALETTE_ROLE_LABELS[role]}</span>
			{#each ['light', 'dark'] as const as scheme (scheme)}
				<input
					type="color"
					name="palette.{scheme}.{role}"
					value={resolvePalette(theme.config, scheme)[role]}
					aria-label="{PALETTE_ROLE_LABELS[role]}, {scheme}"
					class="h-8 w-14 rounded border border-[var(--dash-border)]"
				/>
			{/each}
		{/each}
	</div>
</fieldset>

<fieldset class="flex flex-col gap-2 text-sm text-[var(--dash-text-secondary)]">
	<legend class="mb-1 text-sm font-medium text-[var(--dash-text)]"> Behaviour </legend>
	<label class="flex items-center gap-2">
		<input type="checkbox" name="schemeSwitcher" checked={!!theme.config.schemeSwitcher} />
		Let visitors switch between light and dark
	</label>
	<label class="flex items-center gap-2">
		<input type="checkbox" name="animations" checked={!!theme.config.animations} />
		Fade sections in as visitors scroll
	</label>
	<label class="flex items-center gap-2">
		<input type="checkbox" name="logoTint" checked={!!theme.config.logoTint} />
		Paint the logo in the button colour (for a one-colour logo)
	</label>
	<label class="flex items-center gap-2">
		<input type="checkbox" name="plainQuotes" checked={!!theme.config.plainQuotes} />
		Show the quotes on the page background, not a coloured band
	</label>
</fieldset>

<label>
	<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]"> Beside the header </span>
	<select
		name="headerArt"
		value={theme.config.headerArt ?? ''}
		class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
	>
		<option value="">Nothing</option>
		<option value="trace">An agent's runs, as a trace</option>
		<option value="code">A code review</option>
	</select>
</label>

<label>
	<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]"> Contact text </span>
	<span class="mb-1 block text-xs text-[var(--dash-text-secondary)]">
		Shown above your email and phone once a visitor opens "Get in touch". Those two stay off the
		page until a Cloudflare check has passed.
	</span>
	<textarea
		name="contactIntro"
		rows="2"
		maxlength="500"
		value={theme.config.contactIntro ?? ''}
		class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
	></textarea>
</label>

<div class="grid gap-4 sm:grid-cols-2">
	<label>
		<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]"> Footer note </span>
		<span class="mb-1 block text-xs text-[var(--dash-text-secondary)]">
			Put [brackets] around the words the link goes on, or the whole note links.
		</span>
		<input
			name="footerNote"
			maxlength="200"
			value={theme.config.footerNote ?? ''}
			placeholder="e.g. Logo by [Vecteezy]"
			class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
		/>
	</label>
	<label>
		<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]"> Footer note link </span>
		<input
			name="footerNoteUrl"
			type="url"
			value={theme.config.footerNoteUrl ?? ''}
			placeholder="https://"
			class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
		/>
	</label>
</div>

<label class="flex items-start gap-2 text-sm text-[var(--dash-text-secondary)]">
	<input
		type="checkbox"
		name="businessFooter"
		checked={!!theme.config.businessFooter}
		class="mt-1"
	/>
	<span>
		<span class="text-[var(--dash-text)]"> Show your business details in the footer </span>
		<span class="mt-0.5 block text-xs">
			The company name, address, VAT ID and registration number from Profile → Business, in place of
			your name, title and location. They are public on this site once it is on, except in a version
			set to Anonymous.
		</span>
	</span>
</label>

<label class="flex items-start gap-2 text-sm text-[var(--dash-text-secondary)]">
	<input
		type="checkbox"
		name="businessCityOnly"
		checked={!!theme.config.businessCityOnly}
		class="mt-1"
	/>
	<span>
		<span class="text-[var(--dash-text)]">Show the city only</span>
		<span class="mt-0.5 block text-xs">
			Leaves the street and postal code out of the footer, so a home address stays off the site.
		</span>
	</span>
</label>
