/**
 * Everything the parts of a conversation timeline share, in one object that
 * ConversationTimeline makes and hands to each of them.
 *
 * Call it while the component sets up: the view and the editors own effects.
 */
import { timelineDeletes } from './timeline-deletes.svelte';
import { timelineEditing, type TimelineEditing } from './timeline-editing.svelte';
import type { TimelineHost } from './timeline-host';
import { timelineTurns } from './timeline-turns.svelte';
import { timelineVersions } from './timeline-versions.svelte';
import { timelineView } from './timeline-view.svelte';

export function conversationTimeline(host: TimelineHost) {
	const versions = timelineVersions(host);
	const turns = timelineTurns(host);
	// The view's effects are registered before the editors', which is why it gets
	// a function for what is being edited instead of the editors themselves.
	const view = timelineView(host, versions, turns, () => editing.editingIndex);
	const editing: TimelineEditing = timelineEditing(host, versions, turns);
	const deletes = timelineDeletes(host, versions, turns, editing, view);
	return { host, versions, turns, view, editing, deletes };
}

export type Timeline = ReturnType<typeof conversationTimeline>;
