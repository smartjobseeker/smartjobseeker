<script lang="ts">
	/**
	 * Before there is a document for this job: the offer to tailor one, with the
	 * general versions a click away. The host page must expose what the parts
	 * below ask for.
	 */
	import Card from '../../../components/Card.svelte';
	import AnonymousSwitch from './AnonymousSwitch.svelte';
	import DocTypeSwitch from './DocTypeSwitch.svelte';
	import type { TailorBase } from './tailor-base.svelte.ts';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';
	import type { TailoringRun } from './tailoring-run.svelte.ts';
	import TailorOffer from './TailorOffer.svelte';
	import UseGeneral from './UseGeneral.svelte';
	import VersionPicker from './VersionPicker.svelte';

	let {
		run,
		choice,
		base,
		app,
		versions,
		tailored,
		coverage,
		defaultBase,
		profileSlug,
		hasJob,
		templates,
		availableLocales,
		specWarning
	}: Pick<
		DocumentForJobData,
		| 'app'
		| 'versions'
		| 'tailored'
		| 'coverage'
		| 'defaultBase'
		| 'profileSlug'
		| 'hasJob'
		| 'templates'
		| 'availableLocales'
		| 'specWarning'
	> & {
		run: TailoringRun;
		choice: DocumentChoice;
		base: TailorBase;
	} = $props();
</script>

<Card padding="lg">
	<DocTypeSwitch {choice} />
	{#if choice.pickerOpen}
		<VersionPicker
			{app}
			{choice}
			{versions}
			{tailored}
			{coverage}
			{defaultBase}
			{profileSlug}
			{hasJob}
			{templates}
			{availableLocales}
		/>
	{:else}
		<TailorOffer {run} {choice} {base} {versions} {templates} {availableLocales} {specWarning} />
		<!-- The other case, kept quiet: a job that isn't really in here, or
		     one that doesn't need its own document. -->
		<div class="mt-4 border-t border-[var(--dash-border)] pt-3">
			<UseGeneral {app} {choice} {versions} {defaultBase} disabled={run.working} />
		</div>
	{/if}
	<!-- Here too: the version tailored next is made with or without their name. -->
	<div class="mt-4 border-t border-[var(--dash-border)] pt-4">
		<AnonymousSwitch anonymous={!!app.anonymous} />
	</div>
</Card>
