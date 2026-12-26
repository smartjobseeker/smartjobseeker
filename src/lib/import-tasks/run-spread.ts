/**
 * Spreads scheduled browser imports over the time after their hour.
 *
 * A schedule names a whole hour and most tasks keep the default one, so every
 * import used to start in the same minute, for everyone and every day. A
 * browser import now starts at a random moment in the {@link RUN_SPREAD_MINUTES}
 * minutes after its hour, picked anew for each run. A feed import opens no
 * site, so it keeps the hour.
 */

/** Below 60, so a run still starts in the hour its owner picked. */
export const RUN_SPREAD_MINUTES = 45;

/**
 * Move a slot to a random moment after it, for a task that uses a browser.
 *
 * Only ever later. The slot after a run is the first one still ahead, so a run
 * before its hour would find that same day's hour ahead and run twice.
 */
export function spreadRunSlot(slot: Date, fetchMode: string | null | undefined): Date {
	if (fetchMode === 'feed') return slot;
	return new Date(slot.getTime() + Math.floor(Math.random() * RUN_SPREAD_MINUTES * 60_000));
}
