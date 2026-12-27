/** Writes being handled per profile, in this process, which is the only one that serves them. */
const underWay = new Map<number, number>();

/**
 * Take a place among the profile's writes until `release`. `others` is how many
 * held one already.
 *
 * `recentDirectWrites` reads what was logged, and a write logs itself at its end, so
 * calls sent at the same moment each saw a count without the others and passed
 * the ceiling together (SEC-045). A write adds `others` to that count. Some of
 * those end as requests, which only makes the last few under the ceiling ask.
 */
export function holdWrite(profileId: number): { others: number; release: () => void } {
	const others = underWay.get(profileId) ?? 0;
	underWay.set(profileId, others + 1);
	return {
		others,
		release: () => {
			const left = (underWay.get(profileId) ?? 1) - 1;
			if (left > 0) underWay.set(profileId, left);
			else underWay.delete(profileId);
		}
	};
}
