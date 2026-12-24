import { vi } from 'vitest';
import type { StoredDraft } from '../draft-types';

/**
 * The draft endpoint, in memory, answering as server/texts/text-drafts.ts does.
 * `draft` can be set to play another window.
 */
export function draftServer(draft: StoredDraft | null = null) {
	let writes = 0;
	const server = {
		draft,
		down: false,
		calls: [] as string[],
		clear() {
			server.draft = null;
		},
		fetch: vi.fn(async (url: string, init: RequestInit) => {
			if (server.down) throw new TypeError('Failed to fetch');
			server.calls.push(`${init.method} ${url}`);
			const body = init.body ? JSON.parse(String(init.body)) : {};
			const matches = (server.draft?.revision ?? null) === (body.revision ?? null);
			let ok = true;
			if (init.method === 'PUT') {
				ok = matches;
				if (ok) {
					const { content, baseVersionId } = body;
					server.draft = { content, baseVersionId, revision: `written-${++writes}` };
				}
			} else if (init.method === 'DELETE') {
				ok = matches || server.draft === null;
				if (ok) server.draft = null;
			}
			return new Response(JSON.stringify({ draft: server.draft }), { status: ok ? 200 : 409 });
		})
	};
	vi.stubGlobal('fetch', server.fetch);
	return server;
}
