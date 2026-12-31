<script lang="ts">
	/**
	 * Send a general version, or another one: a list of them, and a click on one
	 * sends it. The template and the language say how a document goes out rather
	 * than which, so they stay as they are and are under Options. The host page
	 * must expose `setCvSent`.
	 */
	import { enhance } from '$app/forms';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faChevronDown, faCircleNotch } from '@fortawesome/free-solid-svg-icons';
	import { clickOutside, keepInView } from '#lib/actions/popover.ts';
	import type { DocumentChoice } from './document-choice.svelte.ts';
	import type { DocumentForJobData } from './document-for-job';

	let {
		app,
		choice,
		versions,
		defaultBase,
		current = null,
		disabled = false
	}: Pick<DocumentForJobData, 'app' | 'versions' | 'defaultBase'> & {
		choice: DocumentChoice;
		/** The general version that goes out now, '' for the plain document. */
		current?: string | null;
		disabled?: boolean;
	} = $props();

	/**
	 * How it goes out now. Not what the options stand on: that may not be saved,
	 * and nothing here shows it.
	 */
	const goesOut = $derived(
		app.cv_type_sent
			? {
					type: app.cv_type_sent === 'cv' ? ('cv' as const) : ('resume' as const),
					template: app.cv_template_sent ?? '',
					locale: app.cv_locale_sent ?? ''
				}
			: { type: choice.docType, template: choice.templateSlug, locale: choice.localeCode }
	);

	/**
	 * The plain document only where it can be sent: with a public version set,
	 * its address shows that one instead.
	 */
	const listed = $derived(
		[
			...(defaultBase?.[goesOut.type]
				? []
				: [
						{ slug: '', name: `Your plain ${goesOut.type === 'cv' ? 'CV' : 'resume'} (no version)` }
					]),
			...versions
		].filter((version) => version.slug !== current)
	);

	let open = $state(false);
	/** The one being switched to, which can take the seconds its PDF does. */
	let picked = $state<string | null>(null);
	let error = $state('');

	function close() {
		if (picked === null) open = false;
	}
</script>

<svelte:window onkeydown={(event) => event.key === 'Escape' && close()} />

{#if listed.length > 0}
	<!-- Outside the button too: a click on it closes the list by itself. -->
	<div class="relative" use:clickOutside={close}>
		<button
			type="button"
			{disabled}
			aria-expanded={open}
			onclick={() => {
				error = '';
				if (open) close();
				else open = true;
			}}
			class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--dash-border)] px-2.5 py-1 text-xs text-[var(--dash-text-secondary)] transition-colors hover:border-[var(--dash-primary)]/60 hover:text-[var(--dash-primary)] disabled:opacity-70"
		>
			{current === null ? 'Use a general version' : 'Use another version'}
			<FontAwesomeIcon icon={faChevronDown} class="h-2 w-2" />
		</button>

		{#if open}
			<form
				method="POST"
				action="?/setCvSent"
				use:keepInView
				use:enhance={({ formData }) => {
					picked = String(formData.get('version_slug') ?? '');
					error = '';
					const saved = choice.handleCvSubmit();
					return async (event) => {
						await saved(event);
						picked = null;
						if (event.result.type === 'success') open = false;
						else {
							const said = event.result.type === 'failure' ? event.result.data?.error : null;
							error = typeof said === 'string' ? said : "That didn't save. Try again.";
						}
					};
				}}
				class="absolute top-full left-0 z-40 mt-1 w-64 rounded-lg border border-[var(--dash-border)] bg-[var(--dash-card)] p-1 text-left shadow-lg"
			>
				<input type="hidden" name="cv_type_sent" value={goesOut.type} />
				<input type="hidden" name="template" value={goesOut.template} />
				<input type="hidden" name="locale" value={goesOut.locale} />
				<div class="max-h-64 overflow-y-auto">
					{#each listed as version (version.slug)}
						<button
							type="submit"
							name="version_slug"
							value={version.slug}
							disabled={picked !== null}
							class="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm text-[var(--dash-text)] hover:bg-[var(--dash-bg-hover)] disabled:opacity-70"
						>
							{version.name}
							{#if picked === version.slug}
								<FontAwesomeIcon icon={faCircleNotch} spin class="h-3 w-3" />
							{/if}
						</button>
					{/each}
				</div>
				{#if error}
					<p role="alert" class="px-2 py-1 text-xs text-[var(--dash-error)]">{error}</p>
				{/if}
			</form>
		{/if}
	</div>
{/if}
