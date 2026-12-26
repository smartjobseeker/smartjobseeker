/**
 * What the device's owner can end when somebody else has the browser: one that
 * was opened by hand, or a running import. The routes that open the browser
 * send it along when they refuse.
 */
export interface TakeOverOffer {
	apiKeyId: number;
	takeOver: 'browser' | 'import';
	/** The import, which is the only one a yes to this ends. */
	runId?: number;
}

export function takeOverOffer(body: unknown): TakeOverOffer | null {
	const { apiKeyId, takeOver, runId } = (body ?? {}) as Partial<TakeOverOffer>;
	if (typeof apiKeyId !== 'number') return null;
	if (takeOver === 'browser') return { apiKeyId, takeOver };
	return takeOver === 'import' && typeof runId === 'number' ? { apiKeyId, takeOver, runId } : null;
}
