<!--
	The language switch at the top of every translatable field, and the place to
	choose which languages it offers.

	One choice for the whole profile, held in the translations store, so turning
	a language on in one field's panel gives every field on every page the tab.
	With only the base language on, the strip is just the gear: a lone "EN" tab
	reads as a control that does nothing.

	Hiding a language is a display choice. Its translations stay, and a resume
	set to that language prints them, which the panel says, because an unticked
	box next to a language name otherwise reads as "delete my Dutch".
-->
<script lang="ts">
	import { faGear } from '@fortawesome/free-solid-svg-icons';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { BASE_LOCALE, LOCALES } from '#lib/resume-translations.ts';
	import { translations } from '#lib/stores/translations.svelte.ts';
	import { clickOutside, keepInView } from '#lib/actions/popover.ts';

	const shown = $derived(LOCALES.filter((l) => translations.languages.includes(l.code)));
	const active = $derived(translations.activeLocale);

	let open = $state(false);
	let error = $state('');

	async function toggle(code: string, on: boolean) {
		error = '';
		const next = on
			? [...translations.languages, code]
			: translations.languages.filter((c) => c !== code);
		if (!(await translations.setLanguages(next))) error = 'Could not save';
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (open && e.key === 'Escape') open = false;
	}}
/>

<div class="relative inline-flex shrink-0 items-center gap-1">
	{#if shown.length > 1}
		<div
			class="inline-flex overflow-hidden rounded-md border border-[var(--dash-border)]"
			role="tablist"
		>
			{#each shown as loc (loc.code)}
				<button
					type="button"
					role="tab"
					aria-selected={active === loc.code}
					title={loc.label}
					onclick={() => translations.setActive(loc.code)}
					class="px-2 py-0.5 text-[11px] font-semibold tracking-wide uppercase transition-colors
						{active === loc.code
						? 'bg-[var(--dash-primary)] text-white'
						: 'text-[var(--dash-text-muted)] hover:bg-[var(--dash-bg)]'}"
				>
					{loc.code}
				</button>
			{/each}
		</div>
	{/if}
	<button
		type="button"
		onclick={() => (open = !open)}
		aria-label="Choose languages"
		aria-expanded={open}
		title="Choose the languages you write your profile in"
		class="rounded p-1 text-[var(--dash-text-muted)] transition-colors hover:text-[var(--dash-primary)]"
	>
		<FontAwesomeIcon icon={faGear} class="h-2.5 w-2.5" />
	</button>

	{#if open}
		<div
			use:keepInView
			use:clickOutside={() => (open = false)}
			class="absolute top-full right-0 z-30 mt-1 w-64 rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] p-3 shadow-lg"
			role="dialog"
			aria-label="Languages"
		>
			<p class="mb-2 text-xs font-semibold text-[var(--dash-text-secondary)]">
				Languages you write in
			</p>
			<ul class="space-y-1">
				{#each LOCALES as loc (loc.code)}
					<li>
						<label class="flex items-center gap-2 text-sm text-[var(--dash-text)]">
							<input
								type="checkbox"
								checked={translations.languages.includes(loc.code)}
								disabled={loc.code === BASE_LOCALE}
								onchange={(e) => toggle(loc.code, e.currentTarget.checked)}
							/>
							{loc.nativeLabel}
							{#if loc.code === BASE_LOCALE}
								<span class="text-xs text-[var(--dash-text-muted)]">(always on)</span>
							{/if}
						</label>
					</li>
				{/each}
			</ul>
			{#if error}
				<p class="mt-2 text-xs text-[var(--dash-error)]">{error}</p>
			{/if}
			<p class="mt-2 text-[11px] text-[var(--dash-text-secondary)]">
				Applies to every field. Turning a language off only hides its tab: its translations stay,
				and a resume in that language still uses them.
			</p>
		</div>
	{/if}
</div>
