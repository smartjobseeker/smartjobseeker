<script lang="ts">
	import type { PageData } from './$types';
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { live, watchLive } from '#lib/components/live-updates.svelte.ts';
	import {
		documentFingerprint,
		previewQuery,
		unchangedNotice,
		type PreviewChoice,
		type PreviewDoc,
		type UnchangedNotice
	} from '#lib/cv-preview.ts';
	import { DEFAULT_TEMPLATE_ID } from '#lib/resume-templates.ts';
	import { BASE_LOCALE } from '#lib/resume-translations.ts';

	let { data }: { data: PageData } = $props();

	const DOC_LABELS: Record<PreviewDoc, string> = {
		resume: 'Resume',
		cv: 'CV',
		complete: 'Complete profile'
	};

	// Ask the live stamp every few seconds rather than every thirty, while this
	// page is open and visible: its `printed` part is what reloads the document.
	watchLive();

	function choose(change: Partial<PreviewChoice>) {
		// The same page with other pickers: a query string, not a route.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		void goto(previewQuery({ ...data.choice, ...change }), { replace: true, reset: false });
	}

	/*
	 * The document is reloaded into a second frame behind the first, which is
	 * shown once it has loaded, at the first one's scroll position. Reloading the
	 * one frame in place blanked it on every save and sent it back to the top,
	 * away from the entry just edited.
	 */
	interface Frame {
		id: number;
		src: string;
		ready: boolean;
		/** A reload of the document on screen, rather than another document. */
		keepScroll: boolean;
		/** Loaded because the profile changed: worth saying when nothing on it did. */
		afterChange: boolean;
	}
	let frames = $state<Frame[]>([]);
	const elements: Record<number, HTMLIFrameElement | undefined> = {};
	let seq = 0;

	function open(src: string, keepScroll: boolean, afterChange = false) {
		frames.push({ id: ++seq, src, ready: false, keepScroll, afterChange });
	}

	/*
	 * Saving an edit to a row this document holds back reloads it and changes
	 * nothing, which looks just like a save that failed. When a reload the
	 * profile caused leaves the page as it was, say so and say why it can be.
	 */
	let notice = $state<UnchangedNotice | null>(null);
	const fingerprints: Record<number, string> = {};

	function fingerprintOf(id: number): string | null {
		try {
			const doc = elements[id]?.contentDocument;
			return doc ? documentFingerprint(doc) : null;
		} catch {
			// Not readable (an error page from elsewhere): no comparison then.
			return null;
		}
	}

	function loaded(frame: Frame) {
		const shown = frames.findLast((f) => f.ready);
		if (frame.keepScroll && shown) {
			const y = elements[shown.id]?.contentWindow?.scrollY ?? 0;
			elements[frame.id]?.contentWindow?.scrollTo(0, y);
		}
		const print = fingerprintOf(frame.id);
		if (print !== null) fingerprints[frame.id] = print;
		const before = shown ? fingerprints[shown.id] : undefined;
		notice =
			frame.afterChange && print !== null && before !== undefined && print === before
				? unchangedNotice(shownNames())
				: null;
		frame.ready = true;
		// Older frames are done with, a slower one still loading included.
		frames = frames.filter((f) => f.id >= frame.id);
		for (const id of Object.keys(fingerprints).map(Number)) {
			if (id < frame.id) delete fingerprints[id];
		}
	}

	/** The names of what is on screen, as the notice says them. */
	function shownNames() {
		const { doc, version, template, lang } = data.choice;
		const isDocument = doc !== 'complete';
		return {
			doc,
			version: isDocument ? (data.versions.find((v) => v.slug === version)?.name ?? version) : null,
			template:
				isDocument && template !== DEFAULT_TEMPLATE_ID
					? (data.templates.find((t) => t.slug === template)?.name ?? template)
					: null,
			language:
				lang === BASE_LOCALE ? null : (data.locales.find((l) => l.code === lang)?.label ?? lang)
		};
	}

	// Another document picked: show it from the top.
	$effect(() => {
		const src = data.documentUrl;
		untrack(() => open(src, false));
	});

	// What it prints changed, by a save here or anywhere else: load it again.
	let seenPrinted: string | null | undefined;
	$effect(() => {
		const printed = live.stamp?.printed;
		if (printed === undefined) return;
		const moved = seenPrinted !== undefined && printed !== seenPrinted;
		seenPrinted = printed;
		if (moved) untrack(() => open(data.documentUrl, true, true));
	});

	function versionLabel(v: PageData['versions'][number]): string {
		const marks = [v.publicResume && 'public resume', v.publicCv && 'public CV'].filter(Boolean);
		return marks.length ? `${v.name} (${marks.join(', ')})` : v.name;
	}

	const selectClass =
		'rounded-lg border border-[var(--dash-border)] bg-[var(--dash-bg)] px-2.5 py-1.5 text-[var(--dash-text)]';
</script>

<svelte:head>
	<title>CV preview - Smart Job Seeker</title>
</svelte:head>

<div class="flex flex-col gap-3">
	<div class="flex flex-wrap items-end gap-x-4 gap-y-2">
		<label class="flex flex-col gap-1">
			<span class="text-xs text-[var(--dash-text-muted)]">Document</span>
			<select
				class={selectClass}
				value={data.choice.doc}
				onchange={(e) => choose({ doc: e.currentTarget.value as PreviewDoc })}
			>
				{#each Object.entries(DOC_LABELS) as [value, label] (value)}
					<option {value}>{label}</option>
				{/each}
			</select>
		</label>

		{#if data.choice.doc !== 'complete' && data.versions.length > 0}
			<label class="flex flex-col gap-1">
				<span class="text-xs text-[var(--dash-text-muted)]">Version</span>
				<select
					class={selectClass}
					value={data.choice.version}
					onchange={(e) => choose({ version: e.currentTarget.value })}
				>
					{#each data.versions as v (v.slug)}
						<option value={v.slug}>{versionLabel(v)}</option>
					{/each}
				</select>
			</label>
		{/if}

		{#if data.choice.doc !== 'complete' && data.templates.length > 0}
			<label class="flex flex-col gap-1">
				<span class="text-xs text-[var(--dash-text-muted)]">Template</span>
				<select
					class={selectClass}
					value={data.choice.template}
					onchange={(e) => choose({ template: e.currentTarget.value })}
				>
					<option value="default">Standard</option>
					{#each data.templates as t (t.slug)}
						<option value={t.slug}>{t.name}</option>
					{/each}
				</select>
			</label>
		{/if}

		{#if data.locales.length > 1}
			<label class="flex flex-col gap-1">
				<span class="text-xs text-[var(--dash-text-muted)]">Language</span>
				<select
					class={selectClass}
					value={data.choice.lang}
					onchange={(e) => choose({ lang: e.currentTarget.value })}
				>
					{#each data.locales as l (l.code)}
						<option value={l.code}>{l.label}</option>
					{/each}
				</select>
			</label>
		{/if}

		<div class="ml-auto flex items-center gap-3 pb-1.5 text-xs">
			<button
				type="button"
				class="cursor-pointer text-[var(--dash-primary)] hover:underline"
				onclick={() => open(data.documentUrl, true)}
			>
				Reload
			</button>
			<!-- A document page built from the profile's slug: not an app route. -->
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href={data.documentUrl}
				target="_blank"
				rel="noopener"
				class="text-[var(--dash-primary)] hover:underline"
			>
				Open on its own
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
			<a href={resolve('/(app)/profile/resume')} class="text-[var(--dash-primary)] hover:underline">
				PDFs
			</a>
		</div>
	</div>

	<p class="text-xs text-[var(--dash-text-muted)]">
		Updates by itself a few seconds after you save a change to your profile, here or in another tab.
		Keep it open beside the editor.
	</p>

	{#if notice}
		<div
			role="status"
			class="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-[var(--dash-text)]"
		>
			<div class="min-w-0 flex-1">
				<p class="font-medium">{notice.title}</p>
				<p class="mt-1 text-xs text-[var(--dash-text-secondary)]">Possible reasons:</p>
				<ul class="mt-0.5 list-disc pl-5 text-xs text-[var(--dash-text-secondary)]">
					{#each notice.reasons as reason (reason)}
						<li>{reason}</li>
					{/each}
				</ul>
			</div>
			<button
				type="button"
				class="cursor-pointer text-xs text-[var(--dash-text-muted)] hover:text-[var(--dash-text)]"
				onclick={() => (notice = null)}
			>
				Dismiss
			</button>
		</div>
	{/if}

	<div
		class="relative overflow-hidden rounded-lg border border-[var(--dash-border)] bg-[#e9e9ec]"
		style="height: max(24rem, calc(100dvh - 65px - var(--imp-offset, 0px) - 13rem))"
	>
		{#each frames as frame (frame.id)}
			<iframe
				bind:this={elements[frame.id]}
				src={frame.src}
				title="{DOC_LABELS[data.choice.doc]} preview"
				class="absolute inset-0 h-full w-full border-0"
				style:visibility={frame.ready ? 'visible' : 'hidden'}
				onload={() => loaded(frame)}
			></iframe>
		{/each}
	</div>
</div>
