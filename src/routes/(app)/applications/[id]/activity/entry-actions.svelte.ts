/**
 * What can be done with an entry of the timeline: open it, edit it, delete it.
 *
 * Call it while a component sets up. One entry at a time is edited or deleted,
 * and that outlives the entry's row, which goes away while a filter leaves it
 * out.
 */
import type { RecordEntry } from './activity-stream';

export type EntryActions = ReturnType<typeof entryActions>;

export function entryActions() {
	let expanded = $state<Record<string, boolean>>({});

	let editingId = $state<string | null>(null);
	let deleteTarget = $state<{ id: string; title: string } | null>(null);

	let editTitle = $state('');
	let editType = $state('');
	let editDate = $state('');
	let editContent = $state('');

	function startEdit(entry: RecordEntry) {
		editingId = entry.id;
		editTitle = entry.title;
		editType = entry.record_type ?? 'note';
		editDate = entry.at ? entry.at.toISOString().slice(0, 10) : '';
		editContent = entry.content;
	}

	function handleMutation(onDone: () => void) {
		return async ({
			result,
			update
		}: {
			result: { type: string };
			update: () => Promise<void>;
		}) => {
			await update();
			if (result.type === 'success') onDone();
		};
	}

	return {
		get expanded() {
			return expanded;
		},
		set expanded(value: Record<string, boolean>) {
			expanded = value;
		},
		get editingId() {
			return editingId;
		},
		set editingId(value: string | null) {
			editingId = value;
		},
		get deleteTarget() {
			return deleteTarget;
		},
		set deleteTarget(value: { id: string; title: string } | null) {
			deleteTarget = value;
		},
		get editTitle() {
			return editTitle;
		},
		set editTitle(value: string) {
			editTitle = value;
		},
		get editType() {
			return editType;
		},
		set editType(value: string) {
			editType = value;
		},
		get editDate() {
			return editDate;
		},
		set editDate(value: string) {
			editDate = value;
		},
		get editContent() {
			return editContent;
		},
		set editContent(value: string) {
			editContent = value;
		},
		startEdit,
		handleMutation
	};
}
