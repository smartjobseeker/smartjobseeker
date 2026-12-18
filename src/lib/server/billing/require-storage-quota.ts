/**
 * Storage-quota guard stub: OSS version (always passes).
 * The cloud version overlays this with per-plan enforcement of
 * `maxStorageBytes` from PLAN_LIMITS, measured by `accountStoredBytes`
 * (`server/uploads/usage.ts`): every file the account holds, whatever kind.
 *
 * Call it before a file is stored, with the bytes about to be written.
 * `insertWithinBudget` (media/items.ts) calls it under a per-account lock, so
 * the check and the insert cannot race another media upload.
 */

/**
 * Ensure storing `incomingBytes` more won't take the account past its plan's
 * storage budget.
 */
export async function requireStorageQuota(_userId: string, _incomingBytes: number): Promise<void> {
	// No-op: unlimited in OSS.
}
