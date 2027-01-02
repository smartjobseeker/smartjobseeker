/** Saves the daily jobs' switch and number, which live with the job preferences. */
export async function saveDailyPicks(
	profileId: number,
	change: { enabled?: boolean; perDay?: number }
): Promise<void> {
	const res = await fetch('/api/job-preferences', {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			profile_id: profileId,
			corpus_picks_enabled: change.enabled,
			corpus_picks_per_day: change.perDay
		})
	});
	if (!res.ok) throw new Error(`Save failed (${res.status})`);
}
