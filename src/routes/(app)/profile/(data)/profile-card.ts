import { diffPayload } from '#lib/components/auto-save.svelte.ts';
import { profileUrl } from '#lib/other-profiles.ts';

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
	await patchProfile(profileId, changed);
}

/** Save columns of the profile row; throws what the server said when it refuses. */
export async function patchProfile(
	profileId: number,
	fields: Record<string, unknown>
): Promise<void> {
	const response = await fetch(`/api/profile/${profileId}`, {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(fields)
	});
	if (!response.ok) {
		const error = await response.json().catch(() => ({}));
		throw new Error(error.message || error.error || `Save failed (${response.status})`);
	}
}

/** Whether an address field may be saved as it is: a web address, or emptied. */
export const savableAddress = (text: string): boolean => !text.trim() || profileUrl(text) !== null;
