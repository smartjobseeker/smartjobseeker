import { diffPayload } from '#lib/components/auto-save.svelte.ts';

/** A card's columns as its form holds them: unset is ''. */
export function textsOf<K extends string>(
	keys: readonly K[],
	profile: object | null | undefined
): Record<K, string> {
	const row = (profile ?? {}) as Record<string, unknown>;
	return Object.fromEntries(keys.map((k) => [k, String(row[k] || '')])) as Record<K, string>;
}

/** Save what a card changed on the profile row; nothing changed is no request. */
export async function saveProfileFields(
	profileId: number,
	fields: Record<string, string>,
	prev: Record<string, string>
): Promise<void> {
	const changed = diffPayload(fields, prev);
	if (Object.keys(changed).length === 0) return;

	const response = await fetch(`/api/profile/${profileId}`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(changed)
	});
	if (!response.ok) {
		const error = await response.json().catch(() => ({}));
		throw new Error(error.message || error.error || `Save failed (${response.status})`);
	}
}
