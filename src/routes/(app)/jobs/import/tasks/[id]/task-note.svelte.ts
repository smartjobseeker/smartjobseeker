/**
 * The task's note, one of its settings.
 *
 * Call it while a component sets up: it owns an effect.
 */
import { untrack } from 'svelte';
import { autoSaveField } from '#lib/components/auto-save.svelte.ts';
import type { PageData } from './$types';

export function taskNote(searchTask: () => PageData['searchTask']) {
	// Seeded once: the page mounts the settings anew for another task.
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
			// The field calls no `onSaved` once the settings are closed.
			searchTask().note = v;
		},
		onSaved: (v) => {
			editNoteInput = v ?? '';
		},
		equal: (a, b) => (a ?? '') === (b ?? ''),
		debounceMs: 700
	});
	$effect(() => {
		noteField.set(editNoteInput.trim() || null);
	});

	return {
		get input() {
			return editNoteInput;
		},
		set input(value) {
			editNoteInput = value;
		},
		field: noteField
	};
}
