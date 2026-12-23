import { onMount, untrack } from 'svelte';
import { autoSaveField } from '#lib/components/auto-save.svelte.ts';
import { sameText } from '#lib/utils/same-text.ts';
import type { DraftText, StoredDraft } from './draft-types';

/**
 * The unsaved edit of a text, kept on the server while it is typed, so that a
 * refresh or another browser carries on from it. The page still decides when it
 * becomes a version; see server/texts/text-drafts.ts for the other half.
 *
 * The saving itself is an `autoSaveField`: debounced, sent before a navigation,
 * and held against closing the tab while it is on its way. What this adds is
 * the draft's revision, and what to do when another window wrote in between.
 *
 * Create it while the component initialises, once per text.
 */
export interface TextDraftSource {
	/** The kind's name in the address: see `TEXT_KIND_NAMES`. */
	kind: 'letter' | 'question' | 'story' | 'cheat_sheet' | 'post';
	/** Null for a text that is not there yet; `create` makes it for the first write. */
	id: number | null;
	create?: () => Promise<number>;
	/** The draft the page loaded with. */
	stored: StoredDraft | null;
}

export interface TextDraft {
	readonly status: 'saving' | 'saved' | 'error';
	/** Whether something is typed that is not a version. */
	readonly active: boolean;
	/** Another window changed or finished this draft. Nothing is stored until one is chosen. */
	readonly conflict: boolean;
	/** What is typed now; null when it is nothing new. */
	set: (text: DraftText | null) => void;
	/** Send what waits and let it land, before the text is saved as a version. */
	settle: () => Promise<void>;
	/** The text was saved as a version, so it is no draft any more. */
	finish: (saved: string) => Promise<void>;
	/** Throw the draft away. Throws when that could not be stored. */
	discard: () => Promise<void>;
	/** Resolve a conflict: store what is typed here over the other one. */
	keepMine: () => void;
	/** Resolve a conflict: show what the other window left. */
	takeTheirs: () => void;
	retry: () => void;
}

const DEBOUNCE_MS = 800;

/** The most a request may carry to outlive its page, with room for the envelope. */
const KEEPALIVE_BYTES = 60_000;

const sameDraft = (a: DraftText | null, b: DraftText | null) =>
	a?.content === b?.content && a?.baseVersionId === b?.baseVersionId;

export function textDraft(
	source: TextDraftSource,
	/** Another window's draft is to be shown here, or, with null, its end. */
	onReplaced: (draft: StoredDraft | null) => void
): TextDraft {
	const { kind, stored, create } = source;
	// Kept here rather than read from the page: a page that opened another text
	// has moved on by the time this one's last write goes out.
	let textId = source.id;
	let revision = stored?.revision ?? null;
	let conflict = $state.raw<{ draft: StoredDraft | null } | null>(null);

	async function request(method: 'GET' | 'PUT' | 'DELETE', payload?: object) {
		const body = payload && JSON.stringify(payload);
		textId ??= (await create?.()) ?? null;
		const res = await fetch(`/api/texts/${kind}/${textId}/draft`, {
			method,
			headers: { 'Content-Type': 'application/json' },
			body,
			// A write on its way out of the page is allowed to finish.
			keepalive: !!body && new Blob([body]).size < KEEPALIVE_BYTES
		});
		if (!res.ok && res.status !== 409) throw new Error('Your draft could not be saved.');
		const { draft } = (await res.json()) as { draft: StoredDraft | null };
		return { ok: res.ok, draft };
	}

	async function store(text: DraftText | null) {
		if (conflict) throw new Error('This draft was changed somewhere else.');
		if (text === null && revision === null) return;
		const { ok, draft } = text
			? await request('PUT', { ...text, revision })
			: await request('DELETE', { revision });
		if (!ok) {
			conflict = { draft };
			throw new Error('This draft was changed somewhere else.');
		}
		revision = draft?.revision ?? null;
	}

	// One write at a time: each is based on the revision the one before it got.
	let last: Promise<void> = Promise.resolve();
	function inTurn(write: () => Promise<void>): Promise<void> {
		const mine = last.then(write);
		last = mine.catch(() => {});
		return mine;
	}

	const field = autoSaveField<DraftText | null>({
		initial: stored && { content: stored.content, baseVersionId: stored.baseVersionId },
		save: (text) => inTurn(() => store(text)),
		equal: sameDraft,
		debounceMs: DEBOUNCE_MS
	});

	function replaceWith(draft: StoredDraft | null) {
		conflict = null;
		revision = draft?.revision ?? null;
		field.reset(draft && { content: draft.content, baseVersionId: draft.baseVersionId });
		onReplaced(draft);
	}

	/** Coming back to this tab: carry on from where another one got to. */
	async function catchUp() {
		const quiet = () => !field.dirty && field.status !== 'saving' && !conflict;
		if (textId === null || !quiet()) return;
		const known = revision;
		const found = await request('GET').catch(() => null);
		// Not over a word typed, or a version saved, while the answer was on its way.
		if (!found || !quiet() || revision !== known) return;
		if ((found.draft?.revision ?? null) !== known) replaceWith(found.draft);
	}

	onMount(() => {
		const onVisibility = () => {
			// A phone may never run this page again once it is out of sight.
			if (document.visibilityState === 'hidden') field.flush();
			else void catchUp();
		};
		document.addEventListener('visibilitychange', onVisibility);
		return () => document.removeEventListener('visibilitychange', onVisibility);
	});

	return {
		get status() {
			if (field.status === 'error') return 'error';
			return field.dirty || field.status === 'saving' ? 'saving' : 'saved';
		},
		get active() {
			return field.value !== null;
		},
		get conflict() {
			return conflict !== null;
		},
		set: (text) => field.set(text),
		async settle() {
			field.flush();
			await last;
		},
		async finish(saved) {
			const left = untrack(() => field.saved);
			const mine = conflict ? null : revision;
			conflict = null;
			revision = null;
			field.reset(null);
			// Saving the version cleared the draft that said the same. One that lags
			// behind it, because its last write failed, goes here.
			if (mine && left && !sameText(left.content, saved)) {
				await request('DELETE', { revision: mine }).catch(() => {});
			}
		},
		async discard() {
			field.reset(null);
			if (conflict) {
				// What is discarded is the text here. The other window's stays.
				conflict = null;
				revision = null;
				return;
			}
			await inTurn(() => store(null));
		},
		keepMine() {
			if (!conflict) return;
			revision = conflict.draft?.revision ?? null;
			conflict = null;
			field.retry();
		},
		takeTheirs() {
			if (conflict) replaceWith(conflict.draft);
		},
		retry: () => field.retry()
	};
}
