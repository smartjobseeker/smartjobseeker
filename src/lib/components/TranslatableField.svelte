<!--
	A profile text field with one bar for what it shows:

	    Summary                      [Default ▾]  EN | NL  ⚙

	Two switches, of two kinds, because they switch different things. The
	language tabs pick the language every field on the page shows (one choice,
	in the translations store). The wording dropdown picks which wording THIS
	field edits: its own text ("Default") or one of its alternatives, and it is
	there only once the field has one. The ⚙ menu holds the languages you write
	in and, under them, the alternative wordings of this field, with the button
	that adds one.

	A wording has its own translations (keyed on its row, FIELD_VARIANT_ENTITY),
	so the Dutch of an alternative is the NL tab while that alternative is
	shown. One row of `EN | NL | Backend` could not say which language the
	Backend tab shows, which is why the two are different controls.

	Any field a translation can be on can carry alternatives
	($lib/field-variants.ts), so every field that has a language switch has the
	wording switch too, with nothing for the page to wire up: the wordings come
	from a store that fetches the profile's once. A field with none looks as it
	always did.

	An alternative edits the LIBRARY, not a document. A wording reaches a
	resume when a version picks it, or when a tailored version chooses it, and
	the line under an open alternative says so, because "add an alternative
	summary" otherwise reads as "change my summary".

	Under an open alternative, "Used by version" lists the library versions and which
	of them print it, and ticks one on or off. That is the version page's
	picker (VersionWordings) seen from the other side, writing the same rows:
	without it, finding out where a wording is used meant opening every
	version. Tailored versions are counted, not listed: each belongs to one
	application, and what it prints is decided on that application's page.
-->
<script lang="ts">
	import type { SaveStatus } from '#lib/components/auto-save.svelte.ts';
	import AutoSaveIndicator from '#lib/components/AutoSaveIndicator.svelte';
	import AutoGrowTextarea from '#lib/components/AutoGrowTextarea.svelte';
	import { onDestroy, untrack, type Snippet } from 'svelte';
	import {
		faCircleInfo,
		faPlus,
		faTrash,
		faWandMagicSparkles
	} from '@fortawesome/free-solid-svg-icons';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import FieldHistory from '#lib/components/FieldHistory.svelte';
	import LocaleTabs from '#lib/components/LocaleTabs.svelte';
	import { BASE_LOCALE, localeLabel } from '#lib/resume-translations.ts';
	import { fieldHistory } from '#lib/stores/field-history.svelte.ts';
	import { translations } from '#lib/stores/translations.svelte.ts';
	import { wordings } from '#lib/stores/wordings.svelte.ts';
	import {
		FIELD_VARIANT_ENTITY,
		FIELD_VARIANT_VALUE,
		isPrintedVariantField,
		isVariantField,
		variantField,
		wordingName,
		type FieldVariant
	} from '#lib/field-variants.ts';

	interface Props {
		entity: string;
		id: number;
		field: string;
		label?: string;
		/** The English base value — owned by the parent form (bindable). */
		value: string;
		multiline?: boolean;
		/** Minimum visible rows; multiline fields grow past this as you type. */
		rows?: number;
		/**
		 * Cap the growth, then scroll. Unbounded by default: most of these
		 * fields save as you type, so there is no button below them to keep
		 * on screen. A form that has one sets its own cap.
		 */
		maxRows?: number;
		placeholder?: string;
		/** Forwarded to the text inputs, e.g. "off" to stop browser autofill. */
		autocomplete?: 'on' | 'off';
		/** Small helper text under the field. */
		hint?: string;
		required?: boolean;
		/** Passed through to the base (English) input, e.g. Enter/Escape handling. */
		onkeydown?: (e: KeyboardEvent) => void;
		/**
		 * Passed through to the base (English) input of the field's own text. The
		 * other inputs keep their own blur handlers — those flush their own saves,
		 * this one is the parent's business (flushing a debounced save of the
		 * base value, typically).
		 */
		onblur?: (e: FocusEvent) => void;
		/**
		 * Whether the field offers alternative wordings. On by default for every
		 * field that can have them; a form that is not the profile's own editor
		 * (a quick-add row, say) turns it off.
		 */
		wordings?: boolean;
		/**
		 * Offer the field's older versions (FieldHistory.svelte). For a page that
		 * saves as you type; it reports its saves to `fieldHistory`. `entity` is for
		 * a section whose translations are stored under another name than its history.
		 */
		history?: boolean | { entity: string };
		/** How saving the field's own text goes, shown under it with its Undo. */
		save?: SaveStatus;
		/** Shown under the field's own text only: it is about that text. */
		children?: Snippet;
	}

	let {
		entity,
		id,
		field,
		label,
		value = $bindable(),
		multiline = false,
		rows = 3,
		maxRows,
		placeholder,
		autocomplete,
		hint,
		required = false,
		onkeydown,
		onblur,
		wordings: offerWordings = true,
		history = false,
		save,
		children
	}: Props = $props();
	/** The text box's id, so the field's label names it. One box shows at a time. */
	const boxId = $props.id();

	// A translation needs a persisted row id; disable tabs until the entity is
	// saved (e.g. on a freshly-created record). A wording needs one too.
	const canTranslate = $derived(Number.isInteger(id) && id > 0);
	const canWord = $derived(
		canTranslate &&
			offerWordings &&
			entity !== FIELD_VARIANT_ENTITY &&
			isVariantField(entity, field)
	);

	$effect(() => {
		if (canTranslate) void translations.ensureLoaded();
	});
	$effect(() => {
		if (canWord) void wordings.ensureLoaded();
	});

	const alternatives = $derived(canWord ? wordings.for(entity, id, field) : []);
	const current = $derived(canWord ? wordings.current(entity, id, field) : null);
	const draft = $derived(current ? wordings.draft(current.id) : null);

	const active = $derived(translations.activeLocale);
	const onBase = $derived(active === BASE_LOCALE);

	// What the translation tab edits: the open alternative's own text, or the
	// field's. Never the field's while an alternative is open — its translation
	// is the translation of the default, not of the wording on screen.
	const target = $derived(
		current
			? { entity: FIELD_VARIANT_ENTITY, id: current.id, field: FIELD_VARIANT_VALUE }
			: { entity, id, field }
	);
	// The field's own placeholder, or the registry's, so an alternative's box
	// says what goes in it even where the page's field has none (a role's title).
	const hintText = $derived(placeholder ?? variantField(entity, field)?.placeholder);

	/** The English text on screen: the open alternative's, or the field's. */
	const baseText = $derived(draft ? draft.value : value);

	const inputClass =
		'w-full px-3 py-2 border border-[var(--dash-border)] rounded-md focus:outline-none focus:ring-2 focus:ring-[var(--dash-primary)] focus:border-transparent';
	// The settings under an open alternative: a size below the text they are about.
	const metaLabelClass = 'text-[11px] leading-tight text-[var(--dash-text-secondary)]';
	const metaInputClass =
		'w-full px-2 py-1 text-xs bg-[var(--dash-card)] border border-[var(--dash-border)] rounded focus:outline-none focus:ring-1 focus:ring-[var(--dash-primary)] focus:border-transparent';
	const chipClass = 'rounded-full border px-2 py-0.5 text-[11px] transition-colors';
	const chipOn = 'border-[var(--dash-primary)] bg-[var(--dash-primary)] text-white';
	const chipOff =
		'border-[var(--dash-border)] bg-[var(--dash-card)] text-[var(--dash-text-muted)] hover:border-[var(--dash-primary)]';

	const translationSave = $derived(
		canTranslate && !onBase
			? translations.saveOf(target.entity, target.id, target.field)
			: undefined
	);
	const wordingSave = $derived(current ? wordings.saveOf(current.id) : undefined);

	/** The history of the text in the box: of the field or a wording, in the open language. */
	const versions = $derived.by(() => {
		if (!history || !canTranslate) return null;
		const of = current
			? target
			: { entity: typeof history === 'object' ? history.entity : entity, id, field };
		if (onBase) return { ...of, label };
		return {
			...of,
			field: `${of.field}.${active}`,
			label: `${label ?? 'this field'} (${localeLabel(active)})`
		};
	});

	// The page reports the saves of the field's own text; these two are saved here.
	const overlaySaved = $derived((onBase ? wordingSave : translationSave)?.status === 'saved');
	$effect(() => {
		if (!overlaySaved) return;
		untrack(() => versions && fieldHistory.saved(versions.entity, versions.id));
	});

	// What could not be saved before the field left the page is its own again.
	$effect(() => {
		const rows = alternatives.map((v) => v.id);
		untrack(() => {
			translations.claim(entity, id, field);
			for (const variantId of rows) {
				wordings.claim(variantId);
				translations.claim(FIELD_VARIANT_ENTITY, variantId, FIELD_VARIANT_VALUE);
			}
		});
	});

	onDestroy(() => {
		translations.release(entity, id, field);
		for (const v of alternatives) {
			wordings.release(v.id);
			translations.release(FIELD_VARIANT_ENTITY, v.id, FIELD_VARIANT_VALUE);
		}
	});

	function restore(text: string) {
		if (!onBase) {
			editTranslation(text);
			flushTranslation();
		} else if (current) {
			wordings.edit(current.id, { value: text });
			wordings.flush(current.id);
		} else value = text;
	}

	function editTranslation(v: string) {
		translations.edit(target.entity, target.id, target.field, v);
	}
	function flushTranslation() {
		translations.flush(target.entity, target.id, target.field);
	}

	function editBase(v: string) {
		if (current) wordings.edit(current.id, { value: v });
		else value = v;
	}
	function blurBase(e: FocusEvent) {
		if (current) wordings.flush(current.id);
		else onblur?.(e);
	}

	/** Focus is in the translation box: show the English it translates. */
	let editing = $state(false);

	let aiBusy = $state(false);
	let aiError = $state('');
	async function aiTranslate() {
		if (aiBusy) return;
		const { entity: e, id: i, field: f } = target;
		const locale = active;
		// Don't silently clobber an existing translation — confirm first.
		if (
			translations.get(e, i, f).trim() &&
			!confirm('Replace the current translation with a new AI translation?')
		) {
			return;
		}
		aiBusy = true;
		aiError = '';
		try {
			const res = await fetch('/api/translations/auto', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ entity: e, id: i, field: f, locale })
			});
			if (res.ok) {
				const data = await res.json();
				const v = data.translations?.[0]?.value;
				// Stored by now. Saved once more, which changes nothing, for its Undo.
				if (typeof v === 'string') {
					translations.edit(e, i, f, v, locale);
					translations.flush(e, i, f, locale);
				}
			} else {
				const body = await res.json().catch(() => null);
				aiError = body?.message ?? 'Translation failed.';
			}
		} catch {
			aiError = 'Translation failed.';
		} finally {
			aiBusy = false;
		}
	}

	let wordingError = $state('');
	let wordingBusy = $state(false);

	function show(variantId: number | null) {
		wordingError = '';
		if (current) wordings.flush(current.id);
		wordings.select(entity, id, field, variantId);
	}

	async function addWording(close: () => void) {
		wordingError = '';
		wordingBusy = true;
		try {
			const failed = await wordings.add(entity, id, field, baseText);
			if (failed) wordingError = failed;
			else close();
		} finally {
			wordingBusy = false;
		}
	}

	async function setDefaultIn(v: FieldVariant, templateId: number, on: boolean) {
		wordingError = '';
		const now = wordings.templatesOf(v.id);
		const next = on ? [...now, templateId] : now.filter((id) => id !== templateId);
		const failed = await wordings.setTemplates(v, next);
		if (failed) wordingError = failed;
	}

	// Only a printed field can be picked per version or be a template's
	// default; About Me has wordings that no document shows.
	const printed = $derived(canWord && isPrintedVariantField(entity, field));
	const libraryVersions = $derived(
		printed ? wordings.versions.filter((v) => v.application_id === null) : []
	);
	const versionName = (versionId: number) =>
		wordings.versions.find((v) => v.id === versionId)?.name ?? 'another version';

	async function setUsedBy(v: FieldVariant, versionId: number, on: boolean) {
		wordingError = '';
		const failed = await wordings.setUse(v, versionId, on);
		if (failed) wordingError = failed;
	}

	async function removeWording(v: FieldVariant) {
		if (
			!confirm(
				`Delete the “${wordings.nameOf(v)}” wording? Any version using it goes back to the field's own text.`
			)
		) {
			return;
		}
		wordingError = '';
		wordingBusy = true;
		try {
			const failed = await wordings.remove(v);
			if (failed) wordingError = failed;
		} finally {
			wordingBusy = false;
		}
	}
</script>

<!--
	Which field this is, as an attribute rather than a position: the e2e test
	once reached the summary's editor with `.last()` and drove About Me for ten
	days after it was added below. A control repeated once per field needs to be
	addressable by that field.
-->
<div class="group/field" data-field-variants={canWord ? field : undefined}>
	<div class="mb-1 flex items-center justify-between gap-2">
		{#if label}
			<label for={boxId} class="block text-sm font-medium text-[var(--dash-text)]">
				{label}{#if required}<span class="text-[var(--dash-error)]">*</span>{/if}
			</label>
		{/if}
		<div class="ml-auto flex min-w-0 items-center gap-1.5">
			{#if versions}
				{#key `${versions.entity}:${versions.id}:${versions.field}`}
					<FieldHistory {...versions} onrestore={restore} />
				{/key}
			{/if}
			{#if alternatives.length > 0}
				<select
					aria-label={label ? `${label}: wording` : 'Wording'}
					title="Which wording of this field you are editing"
					value={current ? String(current.id) : ''}
					onchange={(e) => show(e.currentTarget.value ? Number(e.currentTarget.value) : null)}
					class="max-w-40 truncate rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] py-0.5 pr-6 pl-2 text-[11px] text-[var(--dash-text)] focus:ring-2 focus:ring-[var(--dash-primary)] focus:outline-none"
				>
					<option value="">Default</option>
					{#each alternatives as v (v.id)}
						<option value={String(v.id)}>{wordings.nameOf(v)}</option>
					{/each}
				</select>
			{/if}
			{#if !onBase && canTranslate}
				<button
					type="button"
					onclick={aiTranslate}
					disabled={aiBusy}
					aria-label={aiBusy ? 'Translating…' : 'Auto-translate'}
					title={aiBusy ? 'Translating…' : 'Translate the English text with AI'}
					class="rounded p-1 text-[var(--dash-primary)] transition-opacity hover:opacity-70 disabled:animate-pulse disabled:opacity-50"
				>
					<FontAwesomeIcon icon={faWandMagicSparkles} class="h-3 w-3" />
				</button>
			{/if}
			{#if canTranslate}
				<LocaleTabs fieldSettings={canWord ? wordingSettings : undefined} />
			{/if}
		</div>
	</div>

	{#if onBase || !canTranslate}
		{@render box({
			text: baseText,
			lang: BASE_LOCALE,
			placeholder: hintText,
			oninput: editBase,
			onblur: blurBase,
			own: !current
		})}
	{:else}
		<!--
			The translation takes the English box's place, at its size, so switching
			every field to another language does not push the page down. The English
			is still there to translate from: as the placeholder while the box is
			empty, and in a card floating over the field's own bar while you are in
			it. It used to be a block above the box, which made each field about 30px
			taller and a long page jump by hundreds on every switch.
		-->
		<div class="relative" onfocusin={() => (editing = true)} onfocusout={() => (editing = false)}>
			{#if editing && baseText}
				<div
					class="pointer-events-none absolute right-0 bottom-full left-0 z-20 mb-1 max-h-40 overflow-hidden rounded-md border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2 py-1.5 text-xs whitespace-pre-wrap text-[var(--dash-text-muted)] shadow-md"
					data-translation-source
				>
					<span
						class="mr-1 rounded bg-[var(--dash-card)] px-1 text-[10px] font-semibold tracking-wide uppercase"
					>
						{BASE_LOCALE}
					</span>{baseText}
				</div>
			{/if}
			{@render box({
				text: translations.get(target.entity, target.id, target.field),
				lang: active,
				placeholder: baseText || 'Translation…',
				oninput: editTranslation,
				onblur: flushTranslation,
				own: false
			})}
			<!--
				Under the box, since the English covers the bar while you type. Over the
				space below where the field has no line there, for the same reason of height.
			-->
			{#if translationSave && !current && !hint && !save}
				<div class="absolute top-full right-0 z-10 mt-0.5 bg-[var(--dash-card)] pl-2">
					<AutoSaveIndicator field={translationSave} />
				</div>
			{/if}
		</div>
	{/if}

	{#if aiError && !onBase && canTranslate}
		<p role="alert" class="mt-1 text-xs text-[var(--dash-error)]">{aiError}</p>
	{/if}

	<!-- Same in every language, so a switch does not change the field's height. -->
	{#if (hint || save) && !current}
		<div class="mt-1 flex min-h-4 items-center justify-between gap-3">
			<p class="min-w-0 truncate text-xs text-[var(--dash-text-muted)]">{hint}</p>
			{#if save && onBase}
				<AutoSaveIndicator field={save} />
			{:else if translationSave}
				<AutoSaveIndicator field={translationSave} />
			{/if}
		</div>
	{/if}

	{#if current && draft}
		<!--
			The wording's settings, in one panel under its text and smaller than
			it: the text is what the alternative is, the rest says where it goes.
			A label column rather than labels above, so each line reads as one
			statement ("Used by version: Backend CV") at a glance.
		-->
		<div
			class="mt-2 grid grid-cols-1 items-center gap-x-3 gap-y-1.5 rounded-md border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2.5 py-2 sm:grid-cols-[max-content_1fr]"
		>
			<label class="contents">
				<span class={metaLabelClass}>Name</span>
				<input
					type="text"
					value={draft.label}
					oninput={(e) => wordings.edit(current.id, { label: e.currentTarget.value })}
					onblur={() => wordings.flush(current.id)}
					placeholder={wordingName({ ...current, label: '' }, wordings.list)}
					class={metaInputClass}
				/>
			</label>
			{#if printed}
				{@const uses = wordings.usesOf(current.id)}
				{@const tailored = uses.filter((u) =>
					wordings.versions.some((v) => v.id === u.version_id && v.application_id !== null)
				).length}
				<span class={metaLabelClass}>Used by version</span>
				{#if libraryVersions.length > 0}
					<div class="flex flex-wrap items-center gap-1" role="group" aria-label="Used by version">
						{#each libraryVersions as ver (ver.id)}
							{@const use = uses.find((u) => u.version_id === ver.id)}
							{@const inherited = use?.from != null}
							<button
								type="button"
								aria-pressed={!!use}
								title={!use
									? `Print this wording in ${ver.name}`
									: inherited
										? `${ver.name} builds on ${versionName(use.from!)}, which uses this wording. Click to print the field's own text in ${ver.name} instead`
										: `${ver.name} prints this wording. Click to print the field's own text instead`}
								onclick={() => setUsedBy(current, ver.id, !use)}
								class="{chipClass} {!use
									? chipOff
									: inherited
										? 'border-dashed border-[var(--dash-primary)] text-[var(--dash-primary)]'
										: chipOn}"
							>
								{ver.name}
							</button>
						{/each}
						{#if tailored > 0}
							<span class="ml-0.5 text-[11px] text-[var(--dash-text-muted)]">
								+ {tailored} tailored CV{tailored === 1 ? '' : 's'}
							</span>
						{/if}
					</div>
				{:else}
					<span class="text-[11px] text-[var(--dash-text-muted)]">
						No general versions yet. Make one under Resumes &amp; CVs.
					</span>
				{/if}
			{/if}
			{#if printed}
				<span class={metaLabelClass}>Default for template</span>
				{#if wordings.templates.length > 0}
					{@const inTemplates = wordings.templatesOf(current.id)}
					<div
						class="flex flex-wrap items-center gap-1"
						role="group"
						aria-label="Default for template"
					>
						{#each wordings.templates as t (t.id)}
							{@const on = inTemplates.includes(t.id)}
							<button
								type="button"
								aria-pressed={on}
								title={on
									? `A document in ${t.name} uses this wording unless its version picks another`
									: `Use this wording in ${t.name} when the version picks none`}
								onclick={() => setDefaultIn(current, t.id, !on)}
								class="{chipClass} {on ? chipOn : chipOff}"
							>
								{t.name}
							</button>
						{/each}
					</div>
				{:else}
					<span class="text-[11px] text-[var(--dash-text-muted)]">
						Only the built-in template so far, which prints the field's own text.
					</span>
				{/if}
			{/if}
			<!--
				Last, and a box of its own shape: it is the one setting that is a
				description rather than a choice, read by tailoring to match jobs,
				and as a one-line input under Name it read as a second name.
			-->
			<label class="contents">
				<span class="{metaLabelClass} self-start pt-1">
					Use when tailoring for these kinds of jobs
				</span>
				<AutoGrowTextarea
					minRows={2}
					maxRows={5}
					value={draft.note}
					oninput={(e) => wordings.edit(current.id, { note: e.currentTarget.value })}
					onblur={() => wordings.flush(current.id)}
					placeholder="Describe the jobs, e.g. “agency and consultancy roles, where clients change every few months”"
					class={metaInputClass}
				/>
			</label>
			<div class="flex items-center justify-between gap-3 sm:col-span-2">
				<details class="relative">
					<summary
						class="flex cursor-pointer list-none items-center gap-1 text-[11px] text-[var(--dash-text-muted)] hover:text-[var(--dash-primary)] [&::-webkit-details-marker]:hidden"
					>
						<FontAwesomeIcon icon={faCircleInfo} class="h-3 w-3" /> How a wording reaches a CV
					</summary>
					<div
						class="absolute bottom-full left-0 z-20 mb-1 w-80 max-w-[80vw] space-y-1 rounded-md border border-[var(--dash-border)] bg-[var(--dash-card)] p-2.5 text-[11px] text-[var(--dash-text-secondary)] shadow-lg"
					>
						<p>On its own, an alternative wording doesn't change any CV. A CV prints it when:</p>
						<ul class="list-disc space-y-0.5 pl-4">
							<li>
								its version uses it: turn the version on under “Used by version” above, or choose
								this wording on the version's own page;
							</li>
							<li>
								it is tailored to a job like the ones in “Use when tailoring for these kinds of
								jobs”, and this wording fits that job better than the field's own text;
							</li>
							<li>
								it uses a template this wording is the default for (“Default for template”), and its
								version hasn't chosen a wording for this field itself.
							</li>
						</ul>
					</div>
				</details>
				<span class="flex shrink-0 items-center gap-2">
					{#if !draft.value.trim()}
						<span class="text-[11px] text-[var(--dash-text-muted)]">Needs some text</span>
					{:else if onBase ? wordingSave : translationSave}
						<AutoSaveIndicator field={(onBase ? wordingSave : translationSave)!} />
					{/if}
					<button
						type="button"
						onclick={() => removeWording(current)}
						disabled={wordingBusy}
						class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--dash-text-muted)] hover:text-[var(--dash-error)] disabled:opacity-50"
					>
						<FontAwesomeIcon icon={faTrash} class="h-2.5 w-2.5" /> Delete
					</button>
				</span>
			</div>
		</div>
	{:else}
		{@render children?.()}
	{/if}
	{#if wordingError}
		<p class="mt-1 text-xs text-[var(--dash-error)]">{wordingError}</p>
	{/if}
</div>

{#snippet box(opts: {
	text: string;
	lang: string;
	placeholder: string | undefined;
	oninput: (v: string) => void;
	onblur: (e: FocusEvent) => void;
	/** The field's own base text: the parent's required/keydown apply. */
	own: boolean;
})}
	{#if multiline}
		<AutoGrowTextarea
			minRows={rows}
			{maxRows}
			id={boxId}
			required={opts.own && required}
			placeholder={opts.placeholder}
			onkeydown={opts.own ? onkeydown : undefined}
			lang={opts.lang}
			{autocomplete}
			value={opts.text}
			oninput={(e) => opts.oninput(e.currentTarget.value)}
			onblur={opts.onblur}
			class={inputClass}
		/>
	{:else}
		<input
			type="text"
			id={boxId}
			required={opts.own && required}
			placeholder={opts.placeholder}
			onkeydown={opts.own ? onkeydown : undefined}
			lang={opts.lang}
			{autocomplete}
			value={opts.text}
			oninput={(e) => opts.oninput(e.currentTarget.value)}
			onblur={opts.onblur}
			class={inputClass}
		/>
	{/if}
{/snippet}

{#snippet wordingSettings({ close }: { close: () => void })}
	<p class="mb-1 text-xs font-semibold text-[var(--dash-text-secondary)]">
		Alternative wordings{label ? ` of ${label}` : ''}
	</p>
	<p class="mb-2 text-[11px] text-[var(--dash-text-secondary)]">
		Another way to say this field, for a kind of job. A general version picks one, or tailoring
		chooses it; on its own it changes no document.
	</p>
	{#if alternatives.length > 0}
		<ul class="mb-2 space-y-0.5">
			<li>
				<button
					type="button"
					onclick={() => {
						show(null);
						close();
					}}
					class="w-full truncate rounded px-1.5 py-0.5 text-left text-sm hover:bg-[var(--dash-bg)]
						{current ? 'text-[var(--dash-text)]' : 'font-semibold text-[var(--dash-primary)]'}"
				>
					Default
				</button>
			</li>
			{#each alternatives as v (v.id)}
				<li class="flex items-center gap-1">
					<button
						type="button"
						title={v.note ? `When to use: ${v.note}` : undefined}
						onclick={() => {
							show(v.id);
							close();
						}}
						class="min-w-0 flex-1 truncate rounded px-1.5 py-0.5 text-left text-sm hover:bg-[var(--dash-bg)]
							{current?.id === v.id ? 'font-semibold text-[var(--dash-primary)]' : 'text-[var(--dash-text)]'}"
					>
						{wordings.nameOf(v)}
					</button>
					<button
						type="button"
						aria-label={`Delete “${wordings.nameOf(v)}”`}
						title="Delete this wording"
						onclick={() => removeWording(v)}
						disabled={wordingBusy}
						class="shrink-0 rounded px-1 py-0.5 text-[var(--dash-text-muted)] hover:text-[var(--dash-error)] disabled:opacity-50"
					>
						<FontAwesomeIcon icon={faTrash} class="h-2.5 w-2.5" />
					</button>
				</li>
			{/each}
		</ul>
	{/if}
	<button
		type="button"
		onclick={() => addWording(close)}
		disabled={wordingBusy}
		class="inline-flex items-center gap-1 text-xs text-[var(--dash-primary)] hover:underline disabled:opacity-50"
	>
		<FontAwesomeIcon icon={faPlus} class="h-2.5 w-2.5" /> Add an alternative wording
	</button>
	{#if wordingError}
		<p class="mt-1 text-xs text-[var(--dash-error)]">{wordingError}</p>
	{/if}
{/snippet}
