import { deserialize } from '$app/forms';
import { refreshAll } from '$app/navigation';
import type {
	ConversationEntry,
	DeleteScope,
	TurnLabels
} from '#lib/server/ai-chat/entity-versions.ts';
import type { VersionMark } from '#lib/texts/text-marks.ts';
import { type AssistantRequest, assistantRequest } from '#lib/texts/assistant-requests.ts';
import { askAssistant, openAssistant } from './agent-chat-state.svelte';

/**
 * What the page of a text gives its timeline (ConversationTimeline): saving,
 * using and deleting versions, and the AI steps. A letter, an answer, a story,
 * a cheat sheet and a post all do these the same way, against the form actions
 * of `server/texts/text-page.ts` and the text's own `/api/ai` routes.
 *
 * Every step refreshes the page's data before it resolves, and throws with a
 * message for the user when it fails, which the timeline shows.
 *
 * The values are functions because the page outlives them: a link to another
 * text on the same route swaps `data` and keeps the page.
 */
export interface TextEditorOptions {
	/** The text's part of the API: `/api/ai/<api>/<id>`. */
	api: 'letters' | 'questions' | 'stories' | 'cheatsheets' | 'posts';
	id: () => number;
	/** The page with the form actions. */
	page: (id: number) => string;
	/** What the assistant is asked about, e.g. "cover letter". */
	noun: () => string;
	conversation: () => ConversationEntry[];
	aiChatId: () => number | null;
	/**
	 * Make the text first where it may not be there yet, and give its id. The user
	 * can have left the page by then, and `id` is not that text's.
	 */
	ensureExists?: () => Promise<number>;
	/** Whether its versions are marked final and sent ($lib/texts/text-marks.ts). Default no. */
	marks?: () => boolean;
	/** A draft was asked for. */
	onDraft?: () => void;
}

export function textEditor(options: TextEditorOptions) {
	const { ensureExists = async () => options.id() } = options;

	async function callAi(id: number, step: 'generate' | 'followup', body: object) {
		const res = await fetch(`/api/ai/${options.api}/${id}/${step}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		});
		const result = await res.json();
		if (!result.success) {
			throw new Error(
				result.message || (step === 'generate' ? 'Generation failed' : 'Follow-up failed')
			);
		}
	}

	async function postAction(id: number, action: string, fields: Record<string, string>) {
		const body = new FormData();
		for (const [name, value] of Object.entries(fields)) body.set(name, value);
		const res = await fetch(`${options.page(id)}?/${action}`, {
			method: 'POST',
			headers: { 'x-sveltekit-action': 'true' },
			body
		});
		const result = await res
			.text()
			.then(deserialize)
			.catch(() => null);
		if (result?.type !== 'success') {
			const reason = result?.type === 'failure' ? result.data?.error : null;
			throw new Error(
				typeof reason === 'string' ? reason : "That change couldn't be saved. Please try again."
			);
		}
	}

	async function onSaveVersion(content: string, opts: { deleteAfterVersionId?: number } = {}) {
		await postAction(await ensureExists(), 'save', {
			content,
			...(opts.deleteAfterVersionId
				? { deleteAfterVersionId: String(opts.deleteAfterVersionId) }
				: {})
		});
		await refreshAll();
	}

	const steps = {
		onSaveVersion,

		/** Remove one entry, and what follows it. 'response' keeps the message that asked for it. */
		async onDelete(versionId: number, scope: DeleteScope) {
			await postAction(options.id(), 'deleteEntry', { versionId: String(versionId), scope });
			await refreshAll();
		},

		async onGenerate(mode: 'generate' | 'advice' | 'auto', instructions?: string) {
			await callAi(await ensureExists(), 'generate', {
				mode,
				...(instructions ? { instructions } : {})
			});
			// An "auto" turn may only advise; close enough for counting drafts.
			if (mode !== 'advice') options.onDraft?.();
			await refreshAll();
		},

		async onReview(content: string) {
			const id = await ensureExists();
			// Saved first, unless it is a version already.
			if (!options.conversation().some((e) => e.content === content)) {
				await onSaveVersion(content);
			}
			if (options.aiChatId()) {
				await callAi(id, 'followup', {
					followupRequest: assistantRequest('review', options.noun()),
					includeOriginalContext: true,
					updateContent: false,
					mode: 'review'
				});
			} else {
				await callAi(id, 'generate', { mode: 'review' });
			}
			await refreshAll();
		},

		async onSendFollowup(
			text: string,
			opts: { updateContent: boolean; replaceVersionId?: number; mode?: 'apply_advice' }
		) {
			await callAi(await ensureExists(), 'followup', {
				followupRequest: text,
				includeOriginalContext: true,
				...opts
			});
			await refreshAll();
		}
	};

	/** Make a version the live text, without removing the ones after it. */
	async function onApplyVersion(content: string) {
		await postAction(options.id(), 'applyVersion', { content });
		await refreshAll();
	}

	async function onMarkVersion(versionId: number, mark: VersionMark) {
		await postAction(options.id(), 'markVersion', { versionId: String(versionId), mark });
		await refreshAll();
	}

	/** The assistant in place of the page's own AI. It writes onto a row, so there is one first. */
	const assistantSteps = {
		async onAskAssistant(request: AssistantRequest) {
			// Made while the user left: the assistant would answer about the page they are on.
			if ((await ensureExists()) !== options.id()) return;
			if (request === 'draft') options.onDraft?.();
			askAssistant(assistantRequest(request, options.noun()));
		},
		async onOpenAssistant() {
			if ((await ensureExists()) !== options.id()) return;
			openAssistant();
		}
	};

	return {
		save: onSaveVersion,
		/** Put a version in use, for a page with something to ask first. */
		applyVersion: onApplyVersion,
		/** The timeline's callbacks. `assistantWrites` is the page data's: see `textTimeline`. */
		steps: (assistantWrites: boolean) => ({
			...steps,
			...(options.marks?.() ? { onMarkVersion } : { onApplyVersion }),
			...(assistantWrites ? assistantSteps : {})
		})
	};
}

/** What the timeline calls each turn, for a text called `noun`. */
export function turnLabels(noun: string): TurnLabels {
	return {
		manual_edit: 'Your edit',
		ai_generation: `AI drafted ${noun}`,
		ai_advice: 'AI recommendations',
		ai_review: 'AI review',
		ai_revision: `AI revised ${noun}`,
		agent_revision: `Connected app revised ${noun}`,
		agent_draft: `Connected app drafted ${noun}`
	};
}

/**
 * `use:enhance` for a form beside the timeline, such as a title: the saved value
 * shows at once. Not reset, which would empty the fields: they are bound, and
 * a save that changed nothing brings no new values to fill them with.
 */
export function refreshAfterSave() {
	return async ({ update }: { update: (options?: { reset?: boolean }) => Promise<void> }) => {
		await update({ reset: false });
		await refreshAll();
	};
}
