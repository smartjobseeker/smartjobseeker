<script lang="ts">
	import { untrack } from 'svelte';
	import type { StoredDraft } from '../draft-types';
	import { textDraft, type TextDraft, type TextDraftSource } from '../text-draft.svelte';

	/** A component for a draft to live in: it needs one to be told when it goes. */
	let {
		source,
		onReplaced,
		ready
	}: {
		source: TextDraftSource;
		onReplaced: (draft: StoredDraft | null) => void;
		ready: (draft: TextDraft) => void;
	} = $props();

	untrack(() => ready(textDraft(source, onReplaced)));
</script>
