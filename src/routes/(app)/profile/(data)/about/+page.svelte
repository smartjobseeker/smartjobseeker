<script lang="ts">
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { armOn } from '#lib/actions/arm-on.ts';
	import { faAlignLeft } from '@fortawesome/free-solid-svg-icons';
	import SectionHeader from '../../components/SectionHeader.svelte';
	import Card from '../../../components/Card.svelte';
	import CopyButton from '../../../components/CopyButton.svelte';
	import { autoSaveField, recordsEqual } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import { fieldHistory } from '#lib/stores/field-history.svelte.ts';
	import TranslatableField from '#lib/components/TranslatableField.svelte';
	import AutoTranslateProfile from '#lib/components/AutoTranslateProfile.svelte';
	import { BASE_LOCALE } from '#lib/resume-translations.ts';
	import { translations } from '#lib/stores/translations.svelte.ts';
	import { saveProfileFields, textsOf } from '../profile-card.ts';

	let { data }: { data: PageData } = $props();

	const profile = $derived(data.profile);

	const TEXTS = [
		'title',
		'subtitle',
		'headline',
		'summary',
		'about_me_text',
		'looking_for_text'
	] as const;

	// Seeded once and saved by itself from then on, like Basic Info. `follow`
	// mounts it again when the assistant rewrote a text (`edit_profile`).
	const loaded = untrack(() => textsOf(TEXTS, data.profile));
	let title = $state(loaded.title);
	let subtitle = $state(loaded.subtitle);
	let headline = $state(loaded.headline);
	let summary = $state(loaded.summary);
	let about_me_text = $state(loaded.about_me_text);
	let looking_for_text = $state(loaded.looking_for_text);

	const textsField = autoSaveField<Record<string, string>>({
		armOnInteraction: true,
		initial: { ...loaded },
		follow: () => textsOf(TEXTS, data.profile),
		save: (fields, prev) => saveProfileFields(profile.id, fields, prev),
		onSaved: (v) => {
			fieldHistory.saved('profile', profile.id);
			title = v.title;
			subtitle = v.subtitle;
			headline = v.headline;
			summary = v.summary;
			about_me_text = v.about_me_text;
			looking_for_text = v.looking_for_text;
		},
		equal: recordsEqual,
		debounceMs: 700
	});
	$effect(() =>
		textsField.set({ title, subtitle, headline, summary, about_me_text, looking_for_text })
	);

	/** The text on the language tab that is open: what the count and Copy are about. */
	const shown = (field: string, english: string) =>
		translations.activeLocale === BASE_LOCALE
			? english
			: translations.get('profile', profile.id, field);
</script>

<svelte:head>
	<title>About You - Profile - Smart Job Seeker</title>
</svelte:head>

<!-- These two are pasted into other sites, and those have limits they don't
     mention before you paste: hence a count beside the copy button. -->
{#snippet copyLine(text: string, name: string)}
	{#if text.trim()}
		<div class="mt-1 flex items-center justify-between gap-3">
			<span class="text-xs text-[var(--dash-text-secondary)]">
				{text.length.toLocaleString()} characters
			</span>
			<CopyButton {text} size="sm" label="Copy" title="Copy the {name} text" />
		</div>
	{/if}
{/snippet}

<div class="space-y-6">
	<SectionHeader title="About You" icon={faAlignLeft} />

	<Card padding="lg">
		<div class="space-y-5" use:armOn={textsField.arm}>
			<TranslatableField
				entity="profile"
				id={profile.id}
				history
				field="title"
				autocomplete="off"
				label="Professional Title"
				bind:value={title}
				placeholder="e.g., Senior Software Engineer"
				hint="Shown under your name on your resumes, CVs and portfolio site."
			/>

			<TranslatableField
				entity="profile"
				id={profile.id}
				history
				field="subtitle"
				autocomplete="off"
				label="Subtitle"
				multiline
				rows={2}
				bind:value={subtitle}
				placeholder="e.g., Full-Stack Developer"
				hint="Your role or specialty in one sentence. Shown under your title on the standard CV and on your portfolio site."
			/>

			<TranslatableField
				entity="profile"
				id={profile.id}
				history
				field="headline"
				autocomplete="off"
				label="Headline"
				multiline
				rows={2}
				bind:value={headline}
				placeholder="A short tagline about yourself"
				hint="What you focus on, in one sentence. Shown on your portfolio site, in its search results, and on banners."
			/>

			<TranslatableField
				entity="profile"
				id={profile.id}
				history
				field="summary"
				autocomplete="off"
				label="Professional Summary"
				multiline
				rows={4}
				bind:value={summary}
				placeholder="Write a brief professional summary..."
				hint="The paragraph that opens your resumes and CVs."
			/>

			<TranslatableField
				entity="profile"
				id={profile.id}
				history
				field="about_me_text"
				autocomplete="off"
				label="About Me"
				multiline
				rows={8}
				maxRows={24}
				bind:value={about_me_text}
				placeholder="The longer bio you use on LinkedIn, a portfolio site, a personal page..."
				hint="A few paragraphs about you, for profile pages. Not printed on any resume or CV."
			>
				{@render copyLine(shown('about_me_text', about_me_text), 'About')}
			</TranslatableField>

			<TranslatableField
				entity="profile"
				id={profile.id}
				history
				field="looking_for_text"
				autocomplete="off"
				label="Looking For"
				multiline
				rows={5}
				maxRows={16}
				bind:value={looking_for_text}
				placeholder="e.g., A small product team where I work on both backend and frontend..."
				hint="What you want in your next job, written for employers. Your letters and answers use it where it fits the job, and you can copy it to job sites that ask. Not on your resumes, CVs or portfolio site."
			>
				{@render copyLine(shown('looking_for_text', looking_for_text), 'Looking For')}
			</TranslatableField>
		</div>

		<div class="mt-4 flex justify-end">
			<AutoSaveIndicator field={textsField} />
		</div>
	</Card>

	<AutoTranslateProfile />
</div>
