/**
 * The fields of a form when the stored row changed under it: the stored value,
 * except in a field the user changed since `known`, the values it last showed
 * from the row. That one keeps what was typed.
 */
export function followStored<T extends Record<string, unknown>>(shown: T, known: T, stored: T): T {
	const next = { ...stored };
	for (const key of Object.keys(stored) as (keyof T)[]) {
		if (shown[key] !== known[key]) next[key] = shown[key];
	}
	return next;
}
