import { onDestroy, untrack } from 'svelte';
import { remountOnAppliedChange } from './applied-change-editors.ts';

/**
 * Auto-save state machine for a single form field (or group of fields treated
 * as one). Replaces the manual "show Save/Cancel when dirty" pattern with
 * "save immediately, offer Undo".
 *
 * Usage:
 *   const note = autoSaveField({
 *     initial: searchTask.note,
 *     save: (v) => patchSearchTask({ note: v }),
 *     onSaved: (v) => { searchTask.note = v },
 *     debounceMs: 700,
 *   });
 *
 *   <input bind:value={note.value} onblur={note.flush} />
 *   <AutoSaveIndicator field={note} />
 *
 * Behavior:
 *  - set(v) updates the local value and schedules a save after debounceMs.
 *  - With `armOnInteraction`, set(v) holds off until arm() is first called:
 *    a value that arrives before the user touches the field (browser form
 *    restoration after a reload, autofill) is absorbed as the baseline, not
 *    saved. Wire arm() to a real input/pointer/key event.
 *  - One save at a time. An edit made during one goes out when it is done, so
 *    it names what that save wrote as the value it replaces.
 *  - On success, status flashes "saved" for a few seconds. undo() stays
 *    available after that, until the next edit or until the field goes away. It
 *    posts the previous saved value through the same save fn.
 *  - On failure, the user's value stays put (no snap-back) and retry() re-runs
 *    the save. The next set() also clears the error.
 *  - Pending debounced saves survive navigation: the dashboard layout flushes
 *    every live field from `beforeNavigate` (see flushPendingSaves below), so
 *    callers don't need their own guard.
 */

export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

/**
 * The part of a save that a status pill reads.
 *
 * Narrower than {@link AutoSaveField} on purpose: an indicator needs to know
 * what happened and offer the two ways out of it, and nothing else. Naming that
 * subset is what lets something which is not one field — the aggregate over a
 * whole section's rows, see `sectionRows` — be rendered by the same component
 * without inventing a `value` for it to satisfy a type.
 */
export interface SaveStatus {
	readonly status: AutoSaveStatus;
	/** Last error message, cleared on the next set/retry. */
	readonly error: string | null;
	/** True while a previous value is still recoverable. */
	readonly canUndo: boolean;
	undo: () => void;
	retry: () => void;
}

export interface AutoSaveOptions<T> {
	/** Value that's currently persisted on the server. */
	initial: T;
	/**
	 * Persists a value. Must throw on failure (message is shown to the user).
	 *
	 * `saved` is the value this field last confirmed with the server. For a
	 * record-shaped field it lets the caller send only what changed — see
	 * {@link diffPayload}. Sending the whole record instead means an idle tab
	 * ships its page-load copy of every sibling field on the next save, silently
	 * reverting anything edited elsewhere in the meantime.
	 */
	save: (value: T, saved: T) => Promise<void>;
	/** Called after every successful save (including undo) so the caller can
	 *  sync mirrors like `searchTask.note = v`. */
	onSaved?: (value: T) => void;
	/** Custom equality for deciding whether `set` is a real change. Default
	 *  is Object.is. Text fields usually want `(a,b) => (a??'').trim() === (b??'').trim()`. */
	equal?: (a: T, b: T) => boolean;
	/** Whether a value can be saved at all. One that can't stays in the box, unsaved. */
	canSave?: (value: T) => boolean;
	/** Wait this long after the most recent set() before saving. Default 0
	 *  (save immediately on change). Use ~700ms for free-text inputs. */
	debounceMs?: number;
	/** How long the status says "saved" after a successful save before it goes
	 *  back to idle. Undo outlasts it. Default 5000ms. */
	savedFlashMs?: number;
	/**
	 * Hold saves until the first arm() call. While disarmed, set() absorbs its
	 * argument as the baseline instead of scheduling a save, so a value the
	 * *browser* wrote into a bound input — form restoration after a dev reload,
	 * autofill — is never persisted as if the user had typed it. Wire arm() to a
	 * genuine input/pointer/key event. Default false (armed from the start).
	 */
	armOnInteraction?: boolean;
	/**
	 * The value as the server now holds it, read from the page's `data`, for a
	 * field seeded from `data` once. With it the field follows a change an agent
	 * made: when the reloaded `data` differs from what the field last saved (by
	 * `equal`), the dashboard layout mounts the page again, from the new `data`.
	 * See `applied-change.svelte.ts`.
	 */
	follow?: () => T;
}

export interface AutoSaveField<T> {
	/** Current value (may be ahead of `saved` while typing or saving). */
	readonly value: T;
	/** Last value confirmed by the server. */
	readonly saved: T;
	/** True while a save is pending (debounce) or in flight. */
	readonly dirty: boolean;
	readonly status: AutoSaveStatus;
	/** Last error message, cleared on the next set/retry. */
	readonly error: string | null;
	/** True from a successful save on, for as long as the field lives. Not while
	 *  an edit is unsaved: Undo would then take back that one and the last save. */
	readonly canUndo: boolean;
	/** Update the value and schedule a save. */
	set: (value: T) => void;
	/** Force the debounced save to run now (call on blur for text inputs). */
	flush: () => void;
	/** Retry after an error without requiring the user to re-enter the value. */
	retry: () => void;
	/** Revert to the value saved before the most recent save. */
	undo: () => void;
	/** Enable saving. Call from a real user-interaction handler; only meaningful
	 *  with `armOnInteraction`, an idempotent no-op otherwise. */
	arm: () => void;
	/** Whether saves are enabled yet (see `armOnInteraction`). Always true unless
	 *  that option is set and arm() has not been called. */
	readonly armed: boolean;
	/** Its box is not on the page, so nobody sees a refused save or can retry it.
	 *  One is then kept for when the box is back, and holds up nothing meanwhile:
	 *  `hasPendingSaves` and `hasFailedSaves` leave it out. For a field that
	 *  outlives its UI; false until set. */
	away: boolean;
	/** Re-seed both `value` and `saved` to a new initial (use from the parent's
	 *  navigation/reset path). Cancels any pending save and clears state. */
	reset: (newInitial: T) => void;
	/** Tear down timers. Call from onDestroy if the field outlives its UI. */
	destroy: () => void;
}

/**
 * Every live field, so a navigation guard can push pending debounced saves out
 * before the component tree is torn down. Fields register on creation and
 * deregister in destroy() (wired to onDestroy when created inside a component).
 *
 * Deliberately a plain Set, not a SvelteSet: nothing renders from it, and the
 * two readers below are called from navigation handlers rather than an effect,
 * so reactive membership would only add overhead.
 */
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const liveFields = new Set<AutoSaveField<unknown>>();

/**
 * Run every pending debounced save now. Safe to call from `beforeNavigate`:
 * the fetches are plain requests with no abort signal, so they outlive the
 * component teardown that follows.
 */
export function flushPendingSaves(): void {
	for (const field of liveFields) field.flush();
}

/**
 * Unsaved edits in editors with a Save button of their own (VersionTags): no
 * flush can send them, but they are pending all the same. A plain Set for the
 * reason `liveFields` is one.
 */
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const unsavedEdits = new Set<() => boolean>();

/**
 * Count an editor's unsaved edit as a pending save, for an editor that saves
 * on a button rather than through `autoSaveField`. While `unsaved()` holds, a
 * remount for an applied change waits (the user saves or cancels first) and
 * closing the tab asks first. Registered for the calling component's life;
 * outside component init the caller owns the returned `leave`.
 */
export function holdUnsavedEdit(unsaved: () => boolean): () => void {
	const edit = () => unsaved();
	unsavedEdits.add(edit);
	const leave = () => void unsavedEdits.delete(edit);
	try {
		onDestroy(leave);
	} catch {
		// Not in component init: the caller owns `leave`.
	}
	return leave;
}

/** True when any live field or held editor has an unsaved change or a save in flight. */
export function hasPendingSaves(): boolean {
	for (const field of liveFields) {
		if (field.away && field.status === 'error') continue;
		if (field.dirty || field.status === 'saving') return true;
	}
	for (const unsaved of unsavedEdits) {
		if (unsaved()) return true;
	}
	return false;
}

/** Send what is typed and wait for it, until it is saved or refused, or `maxMs` is over. */
export async function settleSaves(maxMs: number): Promise<void> {
	flushPendingSaves();
	for (let waited = 0; hasPendingSaves() && !hasFailedSaves() && waited < maxMs; waited += 50) {
		await new Promise((done) => setTimeout(done, 50));
	}
}

/** True when a live field's last save was refused and its value is not stored. */
export function hasFailedSaves(): boolean {
	for (const field of liveFields) {
		if (field.status === 'error' && !field.away) return true;
	}
	return false;
}

/**
 * `equal` for a record-shaped field (a section saved as one PATCH). The $effect
 * that feeds such a field rebuilds the object every run, so identity comparison
 * would report a change on every keystroke anywhere on the page.
 */
export function recordsEqual<T extends Record<string, unknown>>(a: T, b: T): boolean {
	const keys = Object.keys(a);
	if (keys.length !== Object.keys(b).length) return false;
	return keys.every((k) => a[k] === b[k]);
}

/** `equal` for a list-shaped field. Compares element identity, in order. */
export function arraysEqual<T>(a: readonly T[], b: readonly T[]): boolean {
	return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * The entries of `next` that differ from `prev` — the PATCH body for a
 * record-shaped field that should only write what the user actually touched.
 *
 * Diff the *request bodies* rather than the form state: the caller's mapping
 * from form fields to API keys usually coerces (`v.stars || null`), and running
 * both sides through the same mapping keeps a coerced no-op (`"" -> null` when
 * the server already holds `null`) out of the payload.
 *
 * A key present in `prev` but absent from `next` is not emitted — callers build
 * both sides with the same function, so that can't happen, and guessing at a
 * deletion would be worse than leaving the field alone.
 */
export function diffPayload<T extends Record<string, unknown>>(next: T, prev: T): Partial<T> {
	const out: Partial<T> = {};
	for (const key of Object.keys(next) as (keyof T)[]) {
		if (!Object.is(next[key], prev[key])) out[key] = next[key];
	}
	return out;
}

/**
 * The PATCH body for a record-shaped field: what changed, and what this tab
 * believed it was changing.
 *
 * {@link diffPayload} answers "what did the user touch", which stops a save from
 * carrying siblings it has no news about. It cannot answer the other question —
 * whether the values it *is* carrying are about to be written over something
 * this tab has never seen. `prev` is a page-load copy of the server refreshed
 * only by this tab's own saves, so every field it sends is sent against a belief
 * that may be hours old and was never rechecked.
 *
 * Sending that belief with the patch is what lets the server refuse rather than
 * apply it — see `updateRow`'s `expected`. Use this instead of `diffPayload` for
 * anything that PATCHes a profile row; the diff alone narrows the blast radius
 * without closing the window.
 *
 * Null when nothing changed, so the caller's early return stays one check.
 */
export function patchBody<T extends Record<string, unknown>>(
	next: T,
	prev: T
): (Partial<T> & { expected: Partial<T> }) | null {
	const changed = diffPayload(next, prev);
	const fields = Object.keys(changed) as (keyof T)[];
	if (fields.length === 0) return null;

	const expected = Object.fromEntries(fields.map((key) => [key, prev[key]])) as Partial<T>;
	return { ...changed, expected };
}

export function autoSaveField<T>(opts: AutoSaveOptions<T>): AutoSaveField<T> {
	const equal = opts.equal ?? Object.is;
	const canSave = opts.canSave ?? (() => true);
	const debounceMs = opts.debounceMs ?? 0;
	const savedFlashMs = opts.savedFlashMs ?? 5000;
	const armOnInteraction = opts.armOnInteraction ?? false;

	let value = $state<T>(opts.initial);
	let saved = $state<T>(opts.initial);
	let previousSaved = $state<T>(opts.initial);
	let status = $state<AutoSaveStatus>('idle');
	let error = $state<string | null>(null);
	let canUndo = $state(false);
	// Plain flag, not $state: it is read only inside set() (an untracked context)
	// and flipped from an event handler; nothing renders from it.
	let armed = !armOnInteraction;
	// Plain for the same reason: read by the functions over `liveFields`.
	let away = false;

	let debounceTimer: ReturnType<typeof setTimeout> | null = null;
	let flashTimer: ReturnType<typeof setTimeout> | null = null;
	let latestSeq = 0;
	/** A save is under way. */
	let running = false;
	/** Another was asked for meanwhile, and runs after it. */
	let again = false;
	/** What was stored before a run of saves on each other's heels: where Undo goes. */
	let runBase: { value: T } | null = null;
	let destroyed = false;

	const dirty = $derived(!equal(value, saved));

	const { follow } = opts;
	const leaveFollow = follow ? remountOnAppliedChange(() => !equal(follow(), saved)) : null;

	function clearDebounce() {
		if (debounceTimer !== null) {
			clearTimeout(debounceTimer);
			debounceTimer = null;
		}
	}

	function clearFlash() {
		if (flashTimer !== null) {
			clearTimeout(flashTimer);
			flashTimer = null;
		}
	}

	function scheduleSave() {
		clearDebounce();
		if (debounceMs > 0) {
			debounceTimer = setTimeout(() => {
				debounceTimer = null;
				void runSave();
			}, debounceMs);
		} else {
			void runSave();
		}
	}

	async function runSave() {
		if (running) {
			again = true;
			return;
		}
		// Reads of `value`/`saved` inside this function may run synchronously
		// inside a caller's $effect (via set → scheduleSave → runSave when
		// debounceMs=0). We untrack them so the caller doesn't depend on our
		// internal state — otherwise our own writes (value=…, saved=…) would
		// re-fire the calling effect.
		if (untrack(() => equal(value, saved) || !canSave(value))) return;
		const seq = ++latestSeq;
		running = true;
		status = 'saving';
		error = null;
		// Clear the "Saved · Undo" pill from a prior cycle — a fresh save means a
		// fresh undo target once this one completes.
		canUndo = false;
		clearFlash();
		const sending = untrack(() => value);
		const rollback = untrack(() => saved);
		runBase ??= { value: rollback };
		let failed: unknown = null;
		try {
			await opts.save(sending, rollback);
		} catch (err) {
			failed = err ?? new Error('Save failed');
		}
		if (seq !== latestSeq) return; // reset() moved the field on to another record
		running = false;
		if (failed === null) saved = sending;

		// Typed meanwhile, whether or not its pause is over: save that too before
		// onSaved, which puts what was sent in the inputs.
		const next = (again || !destroyed) && !equal(value, sending) && canSave(value);
		again = false;
		if (next) {
			clearDebounce();
			void runSave();
			return;
		}

		const base = runBase.value;
		runBase = null;
		if (destroyed) return;
		if (failed !== null) {
			error = failed instanceof Error ? failed.message : 'Save failed';
			status = 'error';
			return;
		}
		previousSaved = base;
		opts.onSaved?.(sending);
		status = 'saved';
		canUndo = true;
		flashTimer = setTimeout(() => {
			flashTimer = null;
			if (status === 'saved') status = 'idle';
		}, savedFlashMs);
	}

	const field: AutoSaveField<T> = {
		get value() {
			return value;
		},
		get saved() {
			return saved;
		},
		get dirty() {
			return dirty;
		},
		get status() {
			return status;
		},
		get error() {
			return error;
		},
		get canUndo() {
			return canUndo && !dirty;
		},
		get armed() {
			return armed;
		},
		get away() {
			return away;
		},
		set away(v: boolean) {
			away = v;
		},
		set(v: T) {
			// untrack the equality reads so a caller inside an $effect doesn't
			// depend on our internal `value`/`saved` — otherwise our own writes
			// here would re-fire the effect (and for object T, `value = v` always
			// looks like a change because it's a new proxy reference).
			if (untrack(() => equal(v, value))) return;
			if (!armed) {
				// No user interaction yet: absorb this value as the new baseline instead
				// of saving it. A dev full-reload or the browser's autofill can push a
				// value into a bound input with no keystroke behind it, and saving that is
				// how the profile location got overwritten with a skill name. arm() (wired
				// to a real event) lifts this.
				value = v;
				saved = v;
				previousSaved = v;
				error = null;
				clearDebounce();
				return;
			}
			value = v;
			error = null;
			if (untrack(() => equal(v, saved))) {
				// Snapped back to the saved value (e.g. user retyped the original).
				// Drop any pending save; leave a lingering "saved" flash alone.
				clearDebounce();
				return;
			}
			if (!canSave(v)) {
				clearDebounce();
				return;
			}
			scheduleSave();
		},
		flush() {
			if (debounceTimer !== null) {
				clearDebounce();
				void runSave();
			}
		},
		retry() {
			if (!untrack(() => equal(value, saved))) void runSave();
		},
		undo() {
			if (!field.canUndo) return;
			// Bump the seq so any in-flight saved-flash teardown is a no-op, then
			// post the previous value back through the same save fn.
			const target = previousSaved;
			value = target;
			// Treat undo as immediate — debounce makes no sense for a deliberate action.
			clearDebounce();
			void runSave();
		},
		arm() {
			armed = true;
		},
		reset(newInitial: T) {
			clearDebounce();
			clearFlash();
			latestSeq++; // invalidate any in-flight save's commit step
			running = false;
			again = false;
			runBase = null;
			value = newInitial;
			saved = newInitial;
			previousSaved = newInitial;
			status = 'idle';
			error = null;
			canUndo = false;
			armed = !armOnInteraction;
		},
		destroy() {
			clearDebounce();
			clearFlash();
			// Not the save under way, nor the edit flush() left waiting for it.
			destroyed = true;
			liveFields.delete(field as AutoSaveField<unknown>);
			leaveFollow?.();
		}
	};

	liveFields.add(field as AutoSaveField<unknown>);

	// Deregister when the calling component goes away. Flush first so a change
	// still inside its debounce window isn't dropped by the teardown — the PATCH
	// is already in flight by the time destroy() invalidates the commit step, so
	// the server still gets it. Callers outside component init (tests, module
	// scope) hit the catch and own destroy() themselves.
	try {
		onDestroy(() => {
			field.flush();
			field.destroy();
		});
	} catch {
		// not in component init — no lifecycle to hook into
	}

	return field;
}
