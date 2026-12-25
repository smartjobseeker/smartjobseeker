/** What the assistant could change on the open page, asked once per page. */
import { page } from '$app/state';
import { agentChatState } from './agent-chat-state.svelte';
import type { ChatThread } from './agent-chat-thread.svelte';

/**
 * What this page's assistant could propose, for the empty state to say so.
 *
 * The panel's whole write half was undiscoverable: nothing anywhere told a
 * user that a job page will offer to rewrite the posting, or that an
 * application page will move it through its stages. They had to guess, and
 * the prompt-side answer to "what can you do" is only reachable by asking.
 *
 * Resolved server-side per route — the list is what a turn sent from here
 * would actually be allowed to do, `authorize` included, rather than what
 * the route declares. Fetched once per route while the panel is open and the
 * thread is empty, because each entry costs the server a read of the row's
 * current values.
 */
export function chatAbilities(chat: ChatThread) {
	let abilities = $state<{ capability: string; title: string }[]>([]);
	// Params and not only the route id: /jobs/[id] is one route and two answers,
	// because one of those jobs may be theirs to edit and the next one not.
	let abilitiesKey: string | undefined;

	$effect(() => {
		const route = page.route.id;
		const params = page.params;
		const profile = chat.profileId;
		// Reading `messages.length` here is what re-arms this after newChat().
		if (!agentChatState.open || !profile || chat.messages.length > 0) return;
		const key = `${profile}|${route}|${JSON.stringify(params)}`;
		if (abilitiesKey === key) return;
		abilitiesKey = key;
		loadAbilities(profile, route ?? null, params);
	});

	async function loadAbilities(
		profile: number,
		route: string | null,
		params: Record<string, string>
	) {
		try {
			// Built by hand rather than with URLSearchParams: this is a one-shot
			// string on the way to fetch(), and the reactive replacement the lint
			// rule asks for is state this never becomes.
			const query = [
				`profile_id=${profile}`,
				`params=${encodeURIComponent(JSON.stringify(params))}`,
				...(route ? [`route=${encodeURIComponent(route)}`] : [])
			].join('&');
			const res = await fetch(`/api/ai/agent/abilities?${query}`);
			const data = await res.json().catch(() => null);
			// A failure is silence, not an error: this is an addition to the empty
			// state, and the sentence it decorates stands on its own.
			abilities = res.ok && data?.success ? (data.here ?? []) : [];
		} catch {
			abilities = [];
		}
	}

	return {
		get list() {
			return abilities;
		}
	};
}
