/**
 * What can be done with an entry of the stream: open its menu, read it in
 * full, edit it, delete it, copy it to a project.
 *
 * Call it while a component sets up. One entry at a time is edited, deleted or
 * copied, and that outlives the entry's card, which goes away while a filter
 * leaves it out.
 */
import { rawId, type RecordEntry } from './activity-stream';
import type { PageData } from './$types';

export type EntryActions = ReturnType<typeof entryActions>;
export type ProjectTarget = PageData['projectTargets'][number];

export function entryActions(projectTargets: () => ProjectTarget[]) {
	let expanded = $state<Record<string, boolean>>({});

	// ---------------------------------------------------------------------
	// Per-entry edit / delete
	// ---------------------------------------------------------------------

	let menuOpenId = $state<string | null>(null);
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
		menuOpenId = null;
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

	// ---------------------------------------------------------------------
	// Copy an entry into a project's Files & code
	// ---------------------------------------------------------------------

	/**
	 * A copy, not a link: the entry stays here and stays editable, and the
	 * project keeps what was true when it was copied. The picker offers every
	 * project of both kinds; a role project's page lives under its role's, which
	 * is why a target carries its role id.
	 */
	let promotingId = $state<string | null>(null);
	let promoteTarget = $state('');
	let promoting = $state(false);
	let promoteResult = $state<
		{ ok: true; message: string; target: ProjectTarget } | { ok: false; message: string } | null
	>(null);

	function startPromote(id: string) {
		promotingId = id;
		editingId = null;
		promoteTarget = '';
		promoteResult = null;
		menuOpenId = null;
	}

	async function promoteEntry(entryId: string) {
		const target = projectTargets().find((t) => `${t.kind}:${t.id}` === promoteTarget);
		if (!target || promoting) return;
		promoting = true;
		promoteResult = null;
		try {
			const res = await fetch(`/api/project-sources/${target.kind}/${target.id}/from-record`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ record_id: Number(rawId(entryId)) })
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) {
				promoteResult = { ok: false, message: body?.message ?? 'Could not copy this entry.' };
				return;
			}
			promoteResult = {
				ok: true,
				message: body?.unchanged
					? `${target.name} already has this entry.`
					: `Copied to ${target.name}.`,
				target
			};
		} catch {
			promoteResult = { ok: false, message: 'Could not copy this entry.' };
		} finally {
			promoting = false;
		}
	}

	return {
		get promoting() {
			return promoting;
		},
		get promoteResult() {
			return promoteResult;
		},
		get expanded() {
			return expanded;
		},
		set expanded(value: Record<string, boolean>) {
			expanded = value;
		},
		get menuOpenId() {
			return menuOpenId;
		},
		set menuOpenId(value: string | null) {
			menuOpenId = value;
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
		get promotingId() {
			return promotingId;
		},
		set promotingId(value: string | null) {
			promotingId = value;
		},
		get promoteTarget() {
			return promoteTarget;
		},
		set promoteTarget(value: string) {
			promoteTarget = value;
		},
		startEdit,
		handleMutation,
		startPromote,
		promoteEntry
	};
}
