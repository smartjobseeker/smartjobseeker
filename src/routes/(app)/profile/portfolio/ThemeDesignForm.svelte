<script lang="ts">
	// The design of one theme: layout, colours, fonts, sections and how much of the career
	// prints. All of it is one form, saved together.
	import type { PageData } from './$types';
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faArrowDown, faArrowUp } from '@fortawesome/free-solid-svg-icons';
	import {
		ACHIEVEMENTS_PER_ROLE_OPTIONS,
		BRIEF_ROLES_AFTER_YEARS_OPTIONS,
		careerDetail,
		type PortfolioLayout
	} from '#lib/portfolio-themes.ts';
	import ShowcaseFields from './ShowcaseFields.svelte';
	import type { Theme, ThemeEditor } from './theme-editor.svelte';

	interface Props {
		theme: Theme;
		editor: ThemeEditor;
		layouts: PageData['layouts'];
		fonts: PageData['fonts'];
	}

	let { theme, editor, layouts, fonts }: Props = $props();

	const SECTION_LABELS: Record<string, string> = {
		header: 'Header',
		summary: 'Summary',
		featured: 'Selected work',
		highlights: 'Highlights',
		work: 'Work experience',
		projects: 'Projects',
		sideProjects: 'Side projects',
		skills: 'Skills',
		education: 'Education',
		certificates: 'Certificates',
		languages: 'Languages',
		references: 'References',
		about: 'About me'
	};

	const LAYOUT_LABELS: Record<PortfolioLayout, string> = {
		basic: 'Basic: one column of sections',
		showcase: 'Showcase: full-height header, About me, quotes band, career cards'
	};

	function fontOf(theme: Theme, which: 'heading' | 'body'): string {
		return theme.config.fonts?.[which] ?? '';
	}
</script>

<form
	method="POST"
	action="?/design"
	use:enhance={() => editor.keepState(theme.id)}
	class="flex flex-col gap-5"
>
	<input type="hidden" name="themeId" value={theme.id} />

	<label>
		<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]">Layout</span>
		<select
			name="layout"
			value={editor.layoutDraft[theme.id]}
			onchange={(e) => editor.changeLayout(theme, e.currentTarget.value as PortfolioLayout)}
			class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
		>
			{#each layouts as layout (layout)}
				<option value={layout}>{LAYOUT_LABELS[layout]}</option>
			{/each}
		</select>
	</label>

	<div class="grid gap-4 sm:grid-cols-3">
		<label>
			<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]">Accent</span>
			<input
				type="color"
				name="accent"
				bind:value={editor.accentDraft[theme.id]}
				class="h-10 w-full rounded border border-[var(--dash-border)]"
			/>
		</label>
		<label>
			<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]"> Heading font </span>
			<select
				name="headingFont"
				class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
			>
				<option value="">Default</option>
				{#each fonts as font (font)}
					<option value={font} selected={fontOf(theme, 'heading') === font}>
						{font}
					</option>
				{/each}
			</select>
		</label>
		<label>
			<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]"> Body font </span>
			<select
				name="bodyFont"
				class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
			>
				<option value="">Default</option>
				{#each fonts as font (font)}
					<option value={font} selected={fontOf(theme, 'body') === font}>{font}</option>
				{/each}
			</select>
		</label>
	</div>

	<fieldset>
		<legend class="mb-2 text-sm font-medium text-[var(--dash-text)]"> Colour scheme </legend>
		<div class="flex gap-4 text-sm text-[var(--dash-text-secondary)]">
			{#each [['', "Visitor's system setting"], ['light', 'Light'], ['dark', 'Dark']] as [value, label] (value)}
				<label class="flex items-center gap-2">
					<input
						type="radio"
						name="colorScheme"
						{value}
						checked={(theme.config.colorScheme ?? '') === value}
					/>
					{label}
				</label>
			{/each}
		</div>
	</fieldset>

	<fieldset>
		<legend class="mb-1 text-sm font-medium text-[var(--dash-text)]">Sections</legend>
		<p class="mb-2 text-xs text-[var(--dash-text-secondary)]">
			A section with nothing in your profile to show is skipped when the site renders, whether or
			not it is ticked here.
		</p>
		<ul class="flex flex-col gap-1">
			{#each editor.orderDraft[theme.id] ?? [] as section, i (section)}
				<li class="flex items-center gap-3 rounded border border-[var(--dash-border)] px-3 py-2">
					<input type="hidden" name="order" value={section} />
					<input
						type="checkbox"
						name="sections"
						value={section}
						checked={editor.enabledDraft[theme.id]?.has(section) ?? false}
						onchange={() => editor.toggle(theme.id, section)}
					/>
					<span class="flex-1 text-sm text-[var(--dash-text)]">
						{SECTION_LABELS[section] ?? section}
					</span>
					{#if editor.layoutDraft[theme.id] === 'showcase' && section !== 'header'}
						<input
							name="title.{section}"
							value={theme.config.titles?.[section] ?? ''}
							maxlength="80"
							placeholder="Heading"
							aria-label="Heading for {SECTION_LABELS[section] ?? section}"
							class="w-40 rounded border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1 text-xs text-[var(--dash-text)]"
						/>
					{/if}
					<button
						type="button"
						title="Move up"
						disabled={i === 0}
						onclick={() => editor.move(theme.id, i, -1)}
						class="p-1 text-[var(--dash-text-secondary)] disabled:opacity-30"
					>
						<FontAwesomeIcon icon={faArrowUp} class="h-3 w-3" />
					</button>
					<button
						type="button"
						title="Move down"
						disabled={i === (editor.orderDraft[theme.id]?.length ?? 0) - 1}
						onclick={() => editor.move(theme.id, i, 1)}
						class="p-1 text-[var(--dash-text-secondary)] disabled:opacity-30"
					>
						<FontAwesomeIcon icon={faArrowDown} class="h-3 w-3" />
					</button>
				</li>
			{/each}
		</ul>
	</fieldset>

	<fieldset>
		<legend class="mb-1 text-sm font-medium text-[var(--dash-text)]">Career</legend>
		<p class="mb-2 text-xs text-[var(--dash-text-secondary)]">
			How much of your career the site prints in full. Projects you feature (the switch on a
			project's page) open it under Selected work, and then every other project is listed as one
			line, its write-up a click away.
		</p>
		<div class="grid grid-cols-1 gap-3 md:grid-cols-2">
			<label>
				<span class="mb-1 block text-sm text-[var(--dash-text)]">Older roles</span>
				<select
					name="briefRolesAfterYears"
					value={String(careerDetail(theme.config).briefRolesAfterYears)}
					class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
				>
					{#each BRIEF_ROLES_AFTER_YEARS_OPTIONS as years (years)}
						<option value={String(years)}>
							{years === 'never'
								? 'Every role in full'
								: `One line each if they ended over ${years} years ago`}
						</option>
					{/each}
				</select>
			</label>
			<label>
				<span class="mb-1 block text-sm text-[var(--dash-text)]"> Achievements per role </span>
				<select
					name="achievementsPerRole"
					value={String(careerDetail(theme.config).achievementsPerRole)}
					class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
				>
					{#each ACHIEVEMENTS_PER_ROLE_OPTIONS as count (count)}
						<option value={String(count)}>
							{count === 'all' ? 'All of them' : `The first ${count}, the rest behind "Show more"`}
						</option>
					{/each}
				</select>
			</label>
		</div>
	</fieldset>

	<label class="block">
		<span class="mb-1 block text-sm font-medium text-[var(--dash-text)]"> Site address </span>
		<span class="mb-2 block text-xs text-[var(--dash-text-secondary)]">
			Where the site lives when it has a domain of its own. Search engines and link previews are
			pointed there. Leave it empty to use this app's address.
		</span>
		<input
			name="siteUrl"
			type="url"
			value={theme.config.siteUrl ?? ''}
			placeholder="https://"
			class="w-full rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-3 py-2 text-[var(--dash-text)]"
		/>
	</label>

	{#if editor.layoutDraft[theme.id] === 'showcase'}
		<ShowcaseFields {theme} />
	{/if}

	<div>
		<button
			type="submit"
			class="rounded-lg bg-[var(--dash-primary)] px-4 py-2 text-white hover:bg-[var(--dash-primary-hover)]"
		>
			Save design
		</button>
	</div>
</form>
