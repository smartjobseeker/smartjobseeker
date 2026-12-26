/**
 * Deleting from a conversation, which rewinds it to before what is deleted, and
 * the question asked first when that takes more along.
 */
import type { DeleteScope } from '#lib/server/ai-chat/entity-versions.ts';
import type { TimelineEditing } from './timeline-editing.svelte';
import type { TimelineHost } from './timeline-host';
import type { TimelineTurns } from './timeline-turns.svelte';
import type { TimelineVersions } from './timeline-versions.svelte';
import type { TimelineView } from './timeline-view.svelte';

export function timelineDeletes(
	host: TimelineHost,
	trail: TimelineVersions,
	turns: TimelineTurns,
	editing: TimelineEditing,
	view: TimelineView
) {
	// Confirm dialog for a delete that takes something worth warning about with it
	// (a version, or the turns recorded after the one being removed).
	let pendingDelete = $state<{
		versionId: number;
		scope: DeleteScope;
		/** As it was when the question was asked: what came since is not in its counts. */
		lastShownId: number;
		laterTurns: number;
		versions: number;
		keepsMessage: boolean;
	} | null>(null);

	/**
	 * Run a delete and reset the view state that a shorter trail invalidates:
	 * the inline editors are keyed by entry index, so after a rewind they would
	 * point at whatever moved into that slot.
	 */
	function runDelete(versionId: number, scope: DeleteScope, lastShownId: number) {
		turns.run('followup', async () => {
			await host.onDelete!(versionId, scope, lastShownId);
			editing.stopEditing();
			turns.editingFeedbackIndex = null;
			view.userExpanded = false;
		});
	}

	/**
	 * Ask first when the delete costs something that cannot be regenerated in a
	 * click — a version, or the turns recorded after this one. Clearing a
	 * trailing reply costs neither, so that stays a single click.
	 */
	function requestDelete(entryIndex: number, scope: DeleteScope) {
		const entry = host.conversation[entryIndex];
		const laterTurns = host.conversation.length - 1 - entryIndex;
		const versions = trail.versionsRemovedFrom(entryIndex);
		const lastShownId = trail.lastShownId!;
		if (laterTurns === 0 && versions === 0) {
			runDelete(entry.versionId, scope, lastShownId);
			return;
		}
		pendingDelete = {
			versionId: entry.versionId,
			scope,
			lastShownId,
			laterTurns,
			versions,
			keepsMessage: scope === 'response' && !!entry.userRequest
		};
	}

	function plural(n: number, one: string, many: string): string {
		return `${n} ${n === 1 ? one : many}`;
	}

	const deleteConfirmMessage = $derived.by(() => {
		const p = pendingDelete;
		if (!p) return '';
		const going: string[] = [];
		if (p.versions > 0) going.push(plural(p.versions, 'version', 'versions'));
		if (p.laterTurns > 0) going.push(plural(p.laterTurns, 'later turn', 'later turns'));
		const lines = [
			going.length
				? `This removes ${going.join(' and ')} from the conversation.`
				: 'This removes the turn from the conversation.'
		];
		if (p.laterTurns > 0) lines.push('The thread continues from here.');
		if (p.keepsMessage) lines.push('Your message stays, so you can edit it and send it again.');
		lines.push('This cannot be undone.');
		return lines.join(' ');
	});

	return {
		get pendingDelete() {
			return pendingDelete;
		},
		set pendingDelete(value) {
			pendingDelete = value;
		},
		get deleteConfirmMessage() {
			return deleteConfirmMessage;
		},
		runDelete,
		requestDelete
	};
}

export type TimelineDeletes = ReturnType<typeof timelineDeletes>;
