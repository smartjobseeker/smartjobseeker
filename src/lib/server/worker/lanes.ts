/**
 * How many jobs a queue worker runs at once, from an environment setting.
 *
 * One when unset or unreadable, and never more than `max`: every lane holds
 * database connections from a pool of ten and spends model-provider rate, so
 * a typo of 100 must not reach BullMQ as written.
 */
export function laneCount(raw: string | undefined, fallback = 1, max = 8): number {
	const n = Number.parseInt(raw ?? '', 10);
	if (!Number.isFinite(n) || n < 1) return fallback;
	return Math.min(n, max);
}
