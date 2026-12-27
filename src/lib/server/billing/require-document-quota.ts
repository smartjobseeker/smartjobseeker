/**
 * Document storage-quota guard stub — OSS version (always passes).
 * The cloud version overlays this with real per-plan enforcement
 * (`maxDocumentProjects` / `maxDocumentBytes` from PLAN_LIMITS).
 * See planning/DOCUMENT-INGESTION.md § "Billing & limits".
 */

/**
 * Ensure this upload won't exceed the user's plan storage quota.
 * @param incomingBytes total extracted-text bytes this upload would add
 * @param incomingProjects number of new document projects this upload creates
 */
export async function requireDocumentQuota(
	_userId: string,
	_incomingBytes: number,
	_incomingProjects: number
): Promise<void> {
	// No-op: unlimited in OSS.
}

/**
 * How many more bytes of extracted text the user's plan takes. Asked before an
 * archive is unpacked, so one never becomes more text than could be kept.
 */
export async function documentBytesLeft(_userId: string): Promise<number> {
	return Infinity; // Unlimited in OSS.
}
