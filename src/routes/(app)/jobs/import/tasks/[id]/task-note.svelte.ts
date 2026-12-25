/**
 * The task's note, edited in the page's header.
 *
 * Call it while a component sets up: it owns an effect.
 */
import { untrack } from 'svelte';
import { autoSaveField } from '#lib/components/auto-save.svelte.ts';
import type { PageData } from './$types';

export function taskNote(searchTask: () => PageData['searchTask']) {
	// Header note — auto-saved with an undo window, matching the fields in
	// <SearchTaskFields> further down the page. `isEditingNote` only controls
	// whether the input is shown; it no longer gates the save.
	let isEditingNote = $state(false);
	// Seeded once per task: the page calls reset() on a move to another one.
	const initialNote = untrack(() => searchTask().note ?? null);
	let editNoteInput = $state(initialNote ?? '');
	const noteField = autoSaveField<string | null>({
		armOnInteraction: true,
		initial: initialNote,
		save: async (v) => {
			const res = await fetch(`/api/import-tasks/${searchTask().id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ note: v ?? '' })
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				throw new Error(body.message || body.error || `Save failed (${res.status})`);
			}
		},
		onSaved: (v) => {
			searchTask().note = v;
			editNoteInput = v ?? '';
		},
		equal: (a, b) => (a ?? '') === (b ?? ''),
		debounceMs: 700
	});
	$effect(() => {
		noteField.set(editNoteInput.trim() || null);
	});

	// Collapse back to the display view. Flushes first so a change still inside
	// the debounce window goes out rather than waiting on a hidden timer.
	function closeNoteEditor() {
		noteField.flush();
		isEditingNote = false;
	}

	/** Starts over from another task's note. */
	function reset(note: string | null) {
		isEditingNote = false;
		editNoteInput = note ?? '';
		noteField.reset(note);
	}

	return {
		get isEditing() {
			return isEditingNote;
		},
		set isEditing(value) {
			isEditingNote = value;
		},
		get input() {
			return editNoteInput;
		},
		set input(value) {
			editNoteInput = value;
		},
		field: noteField,
		close: closeNoteEditor,
		reset
	};
}

export type TaskNote = ReturnType<typeof taskNote>;
