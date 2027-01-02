/** Turns the daily jobs on or off, which is kept with the job preferences. */
export async function saveDailyPicks(profileId: number, enabled: boolean): Promise<void> {
	const res = await fetch('/api/job-preferences', {
		method: 'PATCH',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ profile_id: profileId, corpus_picks_enabled: enabled })
	});
	if (!res.ok) throw new Error(`Save failed (${res.status})`);
}
